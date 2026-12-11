import type { AIProviderId, EmbeddingProviderId, ModelOption } from '../types';
import {
  parseOpenAIModels,
  parseOpenRouterModels,
  parseXaiModels,
  parseDeepSeekModels,
  parseAnthropicModels,
  parseOllamaModels,
  parseGeminiModels,
} from './providerModelParsers';

/**
 * Friendly metadata describing an AI generation provider. Mirrors the information displayed in
 * selection menus across the workspace.
 */
export interface ProviderMetadata {
  id: AIProviderId;
  label: string;
  requiresApiKey: boolean;
  docsUrl?: string;
}

/**
 * Embedding provider information used when configuring vector store integrations.
 */
export interface EmbeddingProviderMetadata {
  id: EmbeddingProviderId;
  label: string;
  requiresApiKey: boolean;
  docsUrl?: string;
  defaultEndpoint?: string;
}

/**
 * Shape describing how to retrieve dynamic model listings from a provider SDK or HTTP endpoint.
 */
export interface ModelEndpointConfiguration {
  url: string;
  requiresApiKey?: boolean;
  buildRequestInit: (options: { apiKey?: string }) => RequestInit | null;
  parse: (payload: unknown) => ModelOption[];
}

/**
 * Composite configuration for a provider including metadata, default models, and endpoint settings.
 */
export interface ProviderConfiguration {
  metadata: ProviderMetadata;
  defaultModel: string;
  fallbackModels: ModelOption[];
  modelEndpoint?: ModelEndpointConfiguration;
}

/**
 * Anthropics' API version header required for model enumeration and text generation.
 */
export const ANTHROPIC_API_VERSION = '2023-06-01';

export const OPENROUTER_DEFAULT_REFERRER = 'https://local.app';

const providerConfigurations: ProviderConfiguration[] = [
  {
    metadata: {
      id: 'gemini',
      label: 'Google Gemini',
      requiresApiKey: true,
      docsUrl: 'https://ai.google.dev/gemini-api/docs',
    },
    // Auto-updating alias that Google keeps pointed at its newest Flash release, which is the
    // most capable model on the Gemini API free tier. Using the alias means the app tracks new
    // Flash generations without a code change (Google gives 2 weeks' notice before re-pointing).
    defaultModel: 'gemini-flash-latest',
    fallbackModels: [
      {
        id: 'gemini-flash-latest',
        label: 'gemini-flash-latest',
        description: 'Newest Gemini Flash (free tier); auto-updates to each new Flash release',
      },
      {
        id: 'gemini-flash-lite-latest',
        label: 'gemini-flash-lite-latest',
        description: 'Newest Flash-Lite (free tier); fastest, highest free-tier rate limits',
      },
    ],
    modelEndpoint: {
      url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
      requiresApiKey: true,
      buildRequestInit: ({ apiKey }) => {
        if (!apiKey || apiKey.trim() === '') {
          return null;
        }
        return {
          method: 'GET',
          headers: { 'x-goog-api-key': apiKey.trim() },
        };
      },
      parse: parseGeminiModels,
    },
  },
  {
    metadata: {
      id: 'openai',
      label: 'OpenAI',
      requiresApiKey: true,
      docsUrl: 'https://platform.openai.com/docs/api-reference',
    },
    defaultModel: 'gpt-4o-mini',
    fallbackModels: [
      { id: 'gpt-4o', label: 'gpt-4o', description: 'Flagship general-purpose model' },
      { id: 'gpt-4o-mini', label: 'gpt-4o-mini', description: 'Fast and cost-effective 4o variant' },
      { id: 'o1-mini', label: 'o1-mini', description: 'Reasoning-optimised model' },
    ],
    modelEndpoint: {
      url: 'https://api.openai.com/v1/models',
      requiresApiKey: true,
      buildRequestInit: ({ apiKey }) => {
        if (!apiKey || apiKey.trim() === '') {
          return null;
        }
        return {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            'Content-Type': 'application/json',
          },
        };
      },
      parse: parseOpenAIModels,
    },
  },
  {
    metadata: {
      id: 'openrouter',
      label: 'OpenRouter',
      requiresApiKey: true,
      docsUrl: 'https://openrouter.ai/docs',
    },
    defaultModel: 'openrouter/auto',
    fallbackModels: [
      { id: 'openrouter/auto', label: 'openrouter/auto', description: 'Smart router that picks the best model' },
      {
        id: 'anthropic/claude-3.5-sonnet',
        label: 'anthropic/claude-3.5-sonnet',
        description: 'Anthropic Claude via OpenRouter',
      },
      { id: 'google/gemini-pro', label: 'google/gemini-pro', description: 'Gemini Pro via OpenRouter' },
    ],
    modelEndpoint: {
      url: 'https://openrouter.ai/api/v1/models',
      requiresApiKey: true,
      buildRequestInit: ({ apiKey }) => {
        if (!apiKey || apiKey.trim() === '') {
          return null;
        }
        const trimmedKey = apiKey.trim();
        const referer = typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : OPENROUTER_DEFAULT_REFERRER;
        return {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${trimmedKey}`,
            'HTTP-Referer': referer,
            'X-Title': 'AI Content Suite',
          },
        };
      },
      parse: parseOpenRouterModels,
    },
  },
  {
    metadata: {
      id: 'xai',
      label: 'xAI (Grok)',
      requiresApiKey: true,
      docsUrl: 'https://docs.x.ai/',
    },
    defaultModel: 'grok-beta',
    fallbackModels: [
      { id: 'grok-beta', label: 'grok-beta', description: 'General purpose Grok model' },
      { id: 'grok-vision-beta', label: 'grok-vision-beta', description: 'Multimodal Grok variant with vision' },
    ],
    modelEndpoint: {
      url: 'https://api.x.ai/v1/models',
      requiresApiKey: true,
      buildRequestInit: ({ apiKey }) => {
        if (!apiKey || apiKey.trim() === '') {
          return null;
        }
        return {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            'Content-Type': 'application/json',
          },
        };
      },
      parse: parseXaiModels,
    },
  },
  {
    metadata: {
      id: 'deepseek',
      label: 'DeepSeek',
      requiresApiKey: true,
      docsUrl: 'https://platform.deepseek.com/docs',
    },
    defaultModel: 'deepseek-chat',
    fallbackModels: [
      { id: 'deepseek-chat', label: 'deepseek-chat', description: 'DeepSeek general chat model' },
      { id: 'deepseek-coder', label: 'deepseek-coder', description: 'DeepSeek code-focused model' },
    ],
    modelEndpoint: {
      url: 'https://api.deepseek.com/models',
      requiresApiKey: true,
      buildRequestInit: ({ apiKey }) => {
        if (!apiKey || apiKey.trim() === '') {
          return null;
        }
        return {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            'Content-Type': 'application/json',
          },
        };
      },
      parse: parseDeepSeekModels,
    },
  },
  {
    metadata: {
      id: 'anthropic',
      label: 'Anthropic Claude',
      requiresApiKey: true,
      docsUrl: 'https://docs.anthropic.com/claude',
    },
    defaultModel: 'claude-3-5-sonnet-latest',
    fallbackModels: [
      {
        id: 'claude-3-5-sonnet-latest',
        label: 'claude-3.5-sonnet-latest',
        description: 'Latest Claude 3.5 Sonnet release',
      },
      {
        id: 'claude-3-opus-latest',
        label: 'claude-3-opus-latest',
        description: 'Claude 3 Opus for high quality outputs',
      },
    ],
    modelEndpoint: {
      url: 'https://api.anthropic.com/v1/models',
      requiresApiKey: true,
      buildRequestInit: ({ apiKey }) => {
        if (!apiKey || apiKey.trim() === '') {
          return null;
        }
        return {
          method: 'GET',
          headers: {
            'x-api-key': apiKey.trim(),
            'anthropic-version': ANTHROPIC_API_VERSION,
            'anthropic-dangerous-direct-browser-access': 'true',
          },
        };
      },
      parse: parseAnthropicModels,
    },
  },
  {
    metadata: {
      id: 'ollama',
      label: 'Ollama (Local)',
      requiresApiKey: false,
      docsUrl: 'https://github.com/ollama/ollama',
    },
    defaultModel: 'llama3.1:8b',
    fallbackModels: [
      { id: 'llama3.1:8b', label: 'llama3.1:8b', description: 'Meta Llama 3.1 8B local model' },
      { id: 'llama3.1:70b', label: 'llama3.1:70b', description: 'Meta Llama 3.1 70B local model' },
      { id: 'qwen2.5:14b', label: 'qwen2.5:14b', description: 'Qwen 2.5 local model' },
    ],
    modelEndpoint: {
      url: 'http://127.0.0.1:11434/api/tags',
      requiresApiKey: false,
      buildRequestInit: () => ({ method: 'GET' }),
      parse: parseOllamaModels,
    },
  },
];

const embeddingProviderConfigurations: Array<{
  metadata: EmbeddingProviderMetadata;
  defaultModel: string;
}> = [
  {
    metadata: {
      id: 'gemini',
      label: 'Google Gemini',
      requiresApiKey: true,
      docsUrl: 'https://ai.google.dev/gemini-api/docs/embeddings',
      // Gemini's OpenAI-compatible surface accepts the same {model, input} body and Bearer key.
      defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/embeddings',
    },
    defaultModel: 'gemini-embedding-001',
  },
  {
    metadata: {
      id: 'openai',
      label: 'OpenAI',
      requiresApiKey: true,
      docsUrl: 'https://platform.openai.com/docs/guides/embeddings',
      defaultEndpoint: 'https://api.openai.com/v1/embeddings',
    },
    defaultModel: 'text-embedding-3-small',
  },
  {
    metadata: {
      id: 'openrouter',
      label: 'OpenRouter',
      requiresApiKey: true,
      docsUrl: 'https://openrouter.ai/docs',
      defaultEndpoint: 'https://openrouter.ai/api/v1/embeddings',
    },
    defaultModel: 'text-embedding-3-small',
  },
  {
    metadata: {
      id: 'ollama',
      label: 'Ollama (Local)',
      requiresApiKey: false,
      docsUrl: 'https://github.com/ollama/ollama',
      defaultEndpoint: 'http://localhost:11434/api/embeddings',
    },
    defaultModel: 'nomic-embed-text',
  },
  {
    metadata: {
      id: 'custom',
      label: 'Custom Endpoint',
      requiresApiKey: false,
    },
    defaultModel: '',
  },
];

/**
 * All configured provider definitions keyed by identifier for quick lookup.
 */
export const PROVIDER_CONFIGURATION_MAP: Record<AIProviderId, ProviderConfiguration> =
  providerConfigurations.reduce((acc, config) => {
    acc[config.metadata.id] = config;
    return acc;
  }, {} as Record<AIProviderId, ProviderConfiguration>);

/**
 * Collection of provider metadata exported as an ordered array for UI rendering.
 */
export const PROVIDER_METADATA_LIST: ProviderMetadata[] = providerConfigurations.map(config => config.metadata);

/**
 * Default model identifier per provider, preserving backward compatibility with existing imports.
 */
export const DEFAULT_PROVIDER_MODELS: Record<AIProviderId, string> = providerConfigurations.reduce(
  (acc, config) => {
    acc[config.metadata.id] = config.defaultModel;
    return acc;
  },
  {} as Record<AIProviderId, string>,
);

/**
 * Fallback model collections used when dynamic fetching is unavailable or fails.
 */
export const PROVIDER_FALLBACK_MODELS: Record<AIProviderId, ModelOption[]> = providerConfigurations.reduce(
  (acc, config) => {
    acc[config.metadata.id] = config.fallbackModels.map(model => ({ ...model }));
    return acc;
  },
  {} as Record<AIProviderId, ModelOption[]>,
);

/**
 * Model endpoint definitions keyed by provider for on-demand lookup.
 */
export const PROVIDER_MODEL_ENDPOINTS: Partial<Record<AIProviderId, ModelEndpointConfiguration>> =
  providerConfigurations.reduce((acc, config) => {
    if (config.modelEndpoint) {
      acc[config.metadata.id] = config.modelEndpoint;
    }
    return acc;
  }, {} as Partial<Record<AIProviderId, ModelEndpointConfiguration>>);

/**
 * Embedding provider metadata and defaults exported for settings management.
 */
export const EMBEDDING_PROVIDER_METADATA_LIST: EmbeddingProviderMetadata[] = embeddingProviderConfigurations.map(
  config => config.metadata,
);

/**
 * Default embedding model selection keyed by provider identifier.
 */
export const DEFAULT_EMBEDDING_MODELS: Record<EmbeddingProviderId, string> = embeddingProviderConfigurations.reduce(
  (acc, config) => {
    acc[config.metadata.id] = config.defaultModel;
    return acc;
  },
  {} as Record<EmbeddingProviderId, string>,
);
