/**
 * Provider dispatcher: holds the active provider/model/credential and routes calls to adapters.
 *
 * Purpose: single entry point (`callProvider`) for every AI feature. Resolves the active
 * configuration, validates credentials, and delegates to the matching adapter in
 * `services/providers/`.
 *
 * External dependencies: HTTP(S) via the adapters (Gemini, OpenAI, OpenRouter, xAI, DeepSeek,
 * Anthropic, local Ollama).
 * Fallback semantics: an empty model falls back to the provider's default model. Adapter errors
 * are re-thrown with the provider label prefixed; `AbortError` is re-thrown untouched so callers
 * can tell cancellation from failure.
 * Timeout strategy: no fixed timeouts; every request honours the caller's `AbortSignal`.
 */
import type { AIProviderId } from '../types';
import { DEFAULT_PROVIDER_MODELS } from '../constants';
import { GENERATION_DEFAULTS } from '../config/generationConfig';
import { OPENROUTER_DEFAULT_REFERRER } from '../config/providerConfig';
import { getProviderLabel, requiresApiKey } from './providerRegistry';
import type { AdapterCallContext, ProviderCallArgs, ProviderTextResponse } from './providers/types';
import { callOpenAICompatible } from './providers/openAICompatibleAdapter';
import { callAnthropic } from './providers/anthropicAdapter';
import { callOllama } from './providers/ollamaAdapter';
import { callGemini } from './providers/geminiAdapter';

export type {
  ResponseFormat,
  ProviderMessage,
  ProviderMessages,
  ProviderAttachment,
  ReasoningBehavior,
  ThinkingBehavior,
  ProviderCallArgs,
  ProviderTextResponse,
} from './providers/types';

interface ActiveProviderConfig {
  providerId: AIProviderId;
  model: string;
  apiKey?: string;
  maxOutputTokens: number;
}

let activeConfig: ActiveProviderConfig = {
  providerId: 'gemini',
  model: DEFAULT_PROVIDER_MODELS.gemini,
  apiKey: undefined,
  maxOutputTokens: GENERATION_DEFAULTS.maxOutputTokens,
};

const ensureConfig = (): ActiveProviderConfig => {
  if (!activeConfig.model || activeConfig.model.trim() === '') {
    const fallbackModel = DEFAULT_PROVIDER_MODELS[activeConfig.providerId];
    if (!fallbackModel) {
      throw new Error('No model configured for the selected provider. Please choose a model in settings.');
    }
    activeConfig = { ...activeConfig, model: fallbackModel };
  }
  const sanitizedMaxTokens = Number.isFinite(activeConfig.maxOutputTokens)
    ? Math.max(1, Math.round(activeConfig.maxOutputTokens))
    : GENERATION_DEFAULTS.maxOutputTokens;
  if (sanitizedMaxTokens !== activeConfig.maxOutputTokens) {
    activeConfig = { ...activeConfig, maxOutputTokens: sanitizedMaxTokens };
  }
  return activeConfig;
};

/**
 * Replaces the active provider configuration used by subsequent `callProvider` invocations.
 *
 * @param config - Provider, optional model (defaults to the provider default), API key, and
 *   default token ceiling.
 * @remarks Side effects: mutates module state. Calls already in flight keep the configuration
 *   they captured when they started.
 */
export const setActiveProviderConfig = (config: {
  providerId: AIProviderId;
  model?: string;
  apiKey?: string;
  maxOutputTokens?: number;
}) => {
  activeConfig = {
    providerId: config.providerId,
    model: config.model && config.model.trim() !== '' ? config.model.trim() : DEFAULT_PROVIDER_MODELS[config.providerId],
    apiKey: config.apiKey && config.apiKey.trim() !== '' ? config.apiKey.trim() : undefined,
    maxOutputTokens:
      typeof config.maxOutputTokens === 'number' && Number.isFinite(config.maxOutputTokens)
        ? Math.max(1, Math.round(config.maxOutputTokens))
        : GENERATION_DEFAULTS.maxOutputTokens,
  };
};

/**
 * Provider configurations pinned to a run's AbortSignal. Every service already threads the run's
 * signal into each provider call, so the signal doubles as a run identity: a multi-step job keeps
 * the provider/model/key it started with even if the user switches tools (which changes the global
 * active config) mid-run. Weak keys mean finished runs are garbage-collected automatically.
 */
const signalBoundConfigs = new WeakMap<AbortSignal, ActiveProviderConfig>();

/**
 * Pins a provider configuration to every `callProvider` invocation that carries `signal`.
 *
 * @param signal - The run's abort signal (one per submission).
 * @param config - Provider, model, API key, and token ceiling for that run.
 * @remarks Side effects: stores the config in a WeakMap keyed by the signal.
 */
export const bindProviderConfigToSignal = (
  signal: AbortSignal,
  config: { providerId: AIProviderId; model?: string; apiKey?: string; maxOutputTokens?: number },
): void => {
  signalBoundConfigs.set(signal, {
    providerId: config.providerId,
    model: config.model?.trim() || DEFAULT_PROVIDER_MODELS[config.providerId],
    apiKey: config.apiKey?.trim() || undefined,
    maxOutputTokens: Number.isFinite(config.maxOutputTokens)
      ? Math.max(1, Math.round(config.maxOutputTokens as number))
      : GENERATION_DEFAULTS.maxOutputTokens,
  });
};

/**
 * Returns the configuration a call should use: the one pinned to its signal when present,
 * otherwise the global active configuration.
 *
 * @param signal - Optional abort signal of the calling run.
 * @returns A copy of the effective configuration.
 */
export const getActiveProviderConfig = (signal?: AbortSignal): ActiveProviderConfig => {
  const bound = signal ? signalBoundConfigs.get(signal) : undefined;
  return bound ? { ...bound } : { ...ensureConfig() };
};

export const getActiveProviderLabel = (): string => getProviderLabel(activeConfig.providerId);

export const getActiveModelName = (): string => ensureConfig().model;

const dispatch = (providerId: AIProviderId, context: AdapterCallContext): Promise<ProviderTextResponse> => {
  switch (providerId) {
    case 'gemini':
      return callGemini(context);
    case 'openai':
      return callOpenAICompatible('https://api.openai.com/v1/chat/completions', 'openai', context);
    case 'openrouter': {
      const referer = typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : OPENROUTER_DEFAULT_REFERRER;
      return callOpenAICompatible('https://openrouter.ai/api/v1/chat/completions', 'openrouter', context, {
        'HTTP-Referer': referer,
        'X-Title': 'AI Content Suite',
      });
    }
    case 'xai':
      return callOpenAICompatible('https://api.x.ai/v1/chat/completions', 'xai', context);
    case 'deepseek':
      return callOpenAICompatible('https://api.deepseek.com/chat/completions', 'deepseek', context);
    case 'anthropic':
      return callAnthropic(context);
    case 'ollama':
      return callOllama(context);
    default:
      throw new Error(`Unsupported provider: ${providerId as string}`);
  }
};

/**
 * Sends a generation request to the active provider.
 *
 * @param args - Messages plus optional generation controls, abort signal, and streaming callback.
 * @returns Normalized answer text and thinking segments.
 * @throws `AbortError` (DOMException) when cancelled; Error prefixed with the provider label for
 *   missing credentials, HTTP failures, or empty responses.
 * @remarks Side effects: network I/O through the selected adapter. The configuration is captured
 *   once at call start so a settings or mode change mid-request cannot switch model or key.
 */
export const callProvider = async ({ responseFormat = 'text', ...args }: ProviderCallArgs): Promise<ProviderTextResponse> => {
  if (args.signal?.aborted) {
    throw new DOMException('Aborted by user', 'AbortError');
  }

  const config = getActiveProviderConfig(args.signal);
  const providerLabel = getProviderLabel(config.providerId);

  if (requiresApiKey(config.providerId) && !config.apiKey) {
    throw new Error(`${providerLabel} requires an API key. Please add it in settings before running this action.`);
  }

  const context: AdapterCallContext = {
    ...args,
    responseFormat,
    model: config.model,
    apiKey: config.apiKey,
    defaultMaxOutputTokens: config.maxOutputTokens,
  };

  try {
    return await dispatch(config.providerId, context);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    console.error('Provider call failed', {
      provider: config.providerId,
      operation: 'callProvider',
      model: config.model,
      failure_class: error instanceof Error ? error.name : typeof error,
      fallback_used: false,
    });
    throw new Error(`${providerLabel} request failed: ${error instanceof Error ? error.message : String(error)}`);
  }
};
