/**
 * Adapter for OpenAI-compatible Chat Completions endpoints (OpenAI, OpenRouter, xAI, DeepSeek).
 *
 * Purpose: translate the provider-agnostic call context into a `/chat/completions` request using
 * the parameter dialect each vendor actually accepts, then normalize the (optionally streamed)
 * response into a `ProviderTextResponse`.
 *
 * External dependencies: HTTPS `fetch` to the vendor endpoint passed in by the dispatcher.
 * Fallback semantics: when a streamed response yields no text, the final `message` object (if the
 * vendor sent one) is normalized instead. Images are sent as `image_url` data URLs where the
 * vendor supports vision; otherwise they are described in text.
 * Timeout strategy: no fixed timeout; cancellation is via the caller's `AbortSignal`.
 */
import { GENERATION_DEFAULTS } from '../../config/generationConfig';
import type { AdapterCallContext, ProviderMessages, ProviderTextResponse } from './types';
import { describeAttachmentsAsText } from './types';
import { collectNormalizedParts, createCollector, extractFirstNonEmpty, finalizeCollector } from './responseNormalizer';
import { collectStreamingParts, createStreamingAccumulator, snapshotStreamingUpdate } from './streamingAccumulator';
import { readSseStream } from './sseReader';

/** Vendor parameter dialects for the Chat Completions surface. */
export type OpenAIDialect = 'openai' | 'openrouter' | 'xai' | 'deepseek';

const OPENAI_REASONING_MODEL_PATTERN = /^(gpt-5|o\d)/i;

/**
 * Detects OpenAI reasoning models, which reject `temperature`/`max_tokens` and instead take
 * `max_completion_tokens` and `reasoning_effort`.
 *
 * @param modelId - Model identifier (an OpenRouter-style `openai/` prefix is ignored).
 * @returns True for the gpt-5 family and o-series models.
 */
export const isOpenAIReasoningModel = (modelId: string): boolean =>
  OPENAI_REASONING_MODEL_PATTERN.test(modelId.replace(/^openai\//i, ''));

const toChatMessages = (messages: ProviderMessages, supportsImages: boolean) =>
  messages.map(message => {
    const attachments = message.attachments ?? [];
    if (attachments.length === 0 || message.role === 'system') {
      return { role: message.role, content: message.content };
    }
    const images = supportsImages && message.role === 'user'
      ? attachments.filter(item => item.mimeType.startsWith('image/'))
      : [];
    const others = attachments.filter(item => !images.includes(item));
    const text = message.content + describeAttachmentsAsText(others);
    if (images.length === 0) {
      return { role: message.role, content: text };
    }
    return {
      role: message.role,
      content: [
        ...(text ? [{ type: 'text', text }] : []),
        ...images.map(item => ({
          type: 'image_url',
          image_url: { url: `data:${item.mimeType};base64,${item.data}` },
        })),
      ],
    };
  });

/**
 * Builds the JSON body for a Chat Completions request in the given vendor dialect.
 *
 * @param dialect - Which vendor's parameter set to emit.
 * @param context - Resolved call context.
 * @param stream - Whether to request SSE streaming.
 * @returns A plain object ready for `JSON.stringify`.
 */
export const buildChatCompletionsBody = (
  dialect: OpenAIDialect,
  context: AdapterCallContext,
  stream: boolean,
): Record<string, unknown> => {
  const { model, messages, maxOutputTokens, temperature, reasoning, responseFormat, defaultMaxOutputTokens } = context;
  const resolvedMaxTokens = typeof maxOutputTokens === 'number'
    ? Math.max(1, Math.round(maxOutputTokens))
    : defaultMaxOutputTokens;
  const resolvedTemperature = typeof temperature === 'number' ? temperature : GENERATION_DEFAULTS.temperature;
  const reasoningEnabled = reasoning?.enabled !== false;
  const effort = reasoning?.effort ?? GENERATION_DEFAULTS.reasoningEffort;

  const body: Record<string, unknown> = {
    model,
    messages: toChatMessages(messages, dialect !== 'deepseek'),
    stream,
  };

  if (dialect === 'openai' && isOpenAIReasoningModel(model)) {
    // Reasoning models reject temperature and max_tokens.
    body.max_completion_tokens = resolvedMaxTokens;
    if (reasoningEnabled) {
      body.reasoning_effort = effort;
    }
  } else if (dialect === 'openai') {
    body.max_completion_tokens = resolvedMaxTokens;
    body.temperature = resolvedTemperature;
  } else {
    body.max_tokens = resolvedMaxTokens;
    body.temperature = resolvedTemperature;
    if (dialect === 'openrouter' && reasoning?.enabled === true) {
      // OpenRouter's unified reasoning control; it maps effort onto each upstream model.
      body.reasoning = { effort };
    }
  }

  if (responseFormat === 'json') {
    body.response_format = { type: 'json_object' };
  }
  return body;
};

const normalizeFinalMessage = (message: any, choice: any): ProviderTextResponse => {
  const collector = createCollector();
  collectNormalizedParts(message?.content, collector);
  collectNormalizedParts(message?.reasoning_content, collector, 'reasoning');
  collectNormalizedParts(message?.reasoning, collector, 'reasoning');
  collectNormalizedParts(message?.thinking, collector, 'thinking');
  collectNormalizedParts(choice?.reasoning, collector, 'reasoning');
  collectNormalizedParts(choice?.thinking, collector, 'thinking');
  const fallback = extractFirstNonEmpty([message?.content, message?.text, choice?.text]);
  return finalizeCollector(collector, fallback);
};

/**
 * Sends a Chat Completions request and normalizes the response.
 *
 * @param endpoint - Full `/chat/completions` URL.
 * @param dialect - Vendor parameter dialect.
 * @param context - Resolved call context (model, key, messages, generation options).
 * @param extraHeaders - Additional vendor headers (e.g. OpenRouter attribution).
 * @returns Normalized answer text and thinking segments.
 * @throws Error with HTTP status and body on non-2xx responses; `AbortError` on cancellation.
 * @remarks Side effects: network I/O; invokes `context.onUpdate` with partial and final results
 *   when provided (streaming mode).
 */
export const callOpenAICompatible = async (
  endpoint: string,
  dialect: OpenAIDialect,
  context: AdapterCallContext,
  extraHeaders: Record<string, string> = {},
): Promise<ProviderTextResponse> => {
  const { apiKey, signal, onUpdate } = context;
  const shouldStream = typeof onUpdate === 'function';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(buildChatCompletionsBody(dialect, context, shouldStream)),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Provider request failed (${response.status}): ${errorText || response.statusText}`);
  }

  if (!shouldStream || !response.body) {
    const data = await response.json();
    const choice = data?.choices?.[0];
    const result = normalizeFinalMessage(choice?.message ?? {}, choice);
    onUpdate?.(result);
    return result;
  }

  const accumulator = createStreamingAccumulator();
  let lastChoice: any = null;
  let finalMessage: any = null;

  await readSseStream(response.body, payload => {
    let parsed: any;
    try {
      parsed = JSON.parse(payload);
    } catch (error) {
      console.warn('Failed to parse provider stream chunk:', error);
      return;
    }
    const choice = parsed?.choices?.[0];
    if (!choice) {
      return;
    }
    lastChoice = choice;
    if (choice.message) {
      finalMessage = choice.message;
    }
    const delta = choice.delta ?? {};
    if (delta.content !== undefined) collectStreamingParts(delta.content, accumulator);
    if (typeof delta.text === 'string') collectStreamingParts(delta.text, accumulator);
    if (delta.reasoning_content !== undefined) collectStreamingParts(delta.reasoning_content, accumulator, 'reasoning');
    if (delta.reasoning !== undefined) collectStreamingParts(delta.reasoning, accumulator, 'reasoning');
    if (delta.thinking !== undefined) collectStreamingParts(delta.thinking, accumulator, 'thinking');
    onUpdate?.(snapshotStreamingUpdate(accumulator));
  });

  let finalResult = snapshotStreamingUpdate(accumulator, true);
  if (!finalResult.text && finalMessage) {
    finalResult = normalizeFinalMessage(finalMessage, lastChoice);
  }
  onUpdate?.(finalResult);
  return finalResult;
};
