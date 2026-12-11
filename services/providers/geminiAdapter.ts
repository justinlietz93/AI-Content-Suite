/**
 * Adapter for the Google Gemini API (Google AI Studio, `generativelanguage.googleapis.com`).
 *
 * Purpose: translate the provider-agnostic call context into a native `generateContent` /
 * `streamGenerateContent` request and normalize the response, separating thought-summary parts
 * (`thought: true`) from answer text.
 *
 * External dependencies: HTTPS `fetch` to `generativelanguage.googleapis.com/v1beta`. The API key
 * is sent in the `x-goog-api-key` header (never in the URL, so it cannot leak into logs/history).
 * Fallback semantics:
 *   - All system messages are merged into `systemInstruction`.
 *   - Thought summaries are requested only for Gemini 2.5+ / alias models that support thinking;
 *     other models (e.g. Gemma) get no `thinkingConfig`, which they would reject.
 *   - Blocked prompts / safety stops surface as explicit errors instead of an empty answer.
 *   - HTTP 429 (free-tier quota) is rewritten into an actionable message.
 * Timeout strategy: no fixed timeout; cancellation is via the caller's `AbortSignal`.
 */
import { GENERATION_DEFAULTS } from '../../config/generationConfig';
import type { ThinkingSegment } from '../../types';
import type { AdapterCallContext, ProviderTextResponse } from './types';
import { readSseStream } from './sseReader';

export const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

const THOUGHT_LABEL = 'Thinking';

/**
 * Determines whether a Gemini model accepts `thinkingConfig`. Gemini 1.x/2.0 and Gemma models do
 * not; Gemini 2.5+, 3.x+ and the auto-updating `-latest` aliases do.
 *
 * @param modelId - Gemini model identifier (a leading `models/` is ignored).
 * @returns True when thought summaries can be requested.
 */
export const supportsGeminiThinking = (modelId: string): boolean => {
  const id = modelId.replace(/^models\//, '').toLowerCase();
  if (!id.startsWith('gemini-')) {
    return false;
  }
  if (/^gemini-(1\.|2\.0)/.test(id)) {
    return false;
  }
  return /^gemini-(\d+(\.\d+)?)-/.test(id) || id.endsWith('-latest');
};

/**
 * Builds the native Gemini request body.
 *
 * @param context - Resolved call context.
 * @returns A plain object ready for `JSON.stringify`.
 */
export const buildGeminiBody = (context: AdapterCallContext): Record<string, unknown> => {
  const { messages, model, maxOutputTokens, temperature, responseFormat, reasoning, thinking, defaultMaxOutputTokens } = context;

  const systemText = messages
    .filter(msg => msg.role === 'system')
    .map(msg => msg.content.trim())
    .filter(Boolean)
    .join('\n\n');

  const contents = messages
    .filter(msg => msg.role !== 'system')
    .map(msg => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [
        ...(msg.attachments ?? []).map(item => ({ inline_data: { mime_type: item.mimeType, data: item.data } })),
        ...(msg.content ? [{ text: msg.content }] : []),
      ],
    }))
    .filter(entry => entry.parts.length > 0);

  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: typeof maxOutputTokens === 'number' ? Math.max(1, Math.round(maxOutputTokens)) : defaultMaxOutputTokens,
    temperature: typeof temperature === 'number' ? temperature : GENERATION_DEFAULTS.temperature,
  };
  if (responseFormat === 'json') {
    generationConfig.responseMimeType = 'application/json';
  }
  // Surface thought summaries only when the caller opted into thinking/reasoning (chat does).
  const wantsThoughts = thinking?.enabled === true || reasoning?.enabled === true;
  if (wantsThoughts && supportsGeminiThinking(model)) {
    generationConfig.thinkingConfig = { includeThoughts: true };
  }

  const body: Record<string, unknown> = { contents, generationConfig };
  if (systemText) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }
  return body;
};

type GeminiAccumulator = { text: string; thoughts: string };

const absorbGeminiChunk = (payload: any, accumulator: GeminiAccumulator): void => {
  const blockReason = payload?.promptFeedback?.blockReason;
  if (blockReason) {
    throw new Error(`Gemini blocked the prompt (${blockReason}). Rephrase the request or remove the flagged content.`);
  }
  const candidate = payload?.candidates?.[0];
  const parts = candidate?.content?.parts;
  if (Array.isArray(parts)) {
    for (const part of parts) {
      if (typeof part?.text !== 'string') continue;
      if (part.thought === true) {
        accumulator.thoughts += part.text;
      } else {
        accumulator.text += part.text;
      }
    }
  }
  const finishReason = candidate?.finishReason;
  if (finishReason && ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(finishReason) && !accumulator.text) {
    throw new Error(`Gemini stopped without an answer (finishReason: ${finishReason}).`);
  }
};

const snapshot = (accumulator: GeminiAccumulator, trim: boolean): ProviderTextResponse => {
  const thoughts = trim ? accumulator.thoughts.trim() : accumulator.thoughts;
  const thinkingSegments: ThinkingSegment[] = thoughts
    ? [{ type: 'thinking', label: THOUGHT_LABEL, text: thoughts }]
    : [];
  return { text: trim ? accumulator.text.trim() : accumulator.text, thinking: thinkingSegments };
};

/**
 * Converts a non-2xx Gemini response into a descriptive error.
 *
 * @param status - HTTP status code.
 * @param bodyText - Raw response body.
 * @returns An Error whose message explains the failure and, for quota errors, what to do.
 */
export const describeGeminiError = (status: number, bodyText: string): Error => {
  let apiMessage = bodyText;
  try {
    apiMessage = JSON.parse(bodyText)?.error?.message ?? bodyText;
  } catch {
    // Body was not JSON; keep the raw text.
  }
  if (status === 429) {
    return new Error(
      `Gemini rate limit or free-tier quota exceeded (429). Wait a minute, switch to a lighter model ` +
      `(e.g. gemini-flash-lite-latest), or enable billing. Details: ${apiMessage}`,
    );
  }
  if (status === 400 && /api key/i.test(apiMessage)) {
    return new Error(`Gemini rejected the API key (400). Create one at aistudio.google.com/apikey. Details: ${apiMessage}`);
  }
  if (status === 404) {
    return new Error(`Gemini model not found (404). Pick a model from the refreshed list in settings. Details: ${apiMessage}`);
  }
  return new Error(`Gemini request failed (${status}): ${apiMessage}`);
};

/**
 * Sends a Gemini generateContent request (streamed via SSE when `onUpdate` is supplied).
 *
 * @param context - Resolved call context; `apiKey` is required.
 * @returns Normalized answer text and a single "Thinking" segment when thoughts were returned.
 * @throws Error on non-2xx responses, blocked prompts, or safety stops; `AbortError` on cancel.
 * @remarks Side effects: network I/O; invokes `context.onUpdate` with partial and final results.
 */
export const callGemini = async (context: AdapterCallContext): Promise<ProviderTextResponse> => {
  const { model, apiKey, signal, onUpdate } = context;
  const shouldStream = typeof onUpdate === 'function';
  const modelPath = encodeURIComponent(model.replace(/^models\//, ''));
  const url = shouldStream
    ? `${GEMINI_API_BASE_URL}/models/${modelPath}:streamGenerateContent?alt=sse`
    : `${GEMINI_API_BASE_URL}/models/${modelPath}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey ?? '',
    },
    body: JSON.stringify(buildGeminiBody(context)),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw describeGeminiError(response.status, errorText || response.statusText);
  }

  const accumulator: GeminiAccumulator = { text: '', thoughts: '' };

  if (!shouldStream || !response.body) {
    absorbGeminiChunk(await response.json(), accumulator);
  } else {
    await readSseStream(response.body, payload => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(payload);
      } catch (error) {
        console.warn('Failed to parse Gemini stream chunk:', error);
        return;
      }
      absorbGeminiChunk(parsed, accumulator);
      onUpdate?.(snapshot(accumulator, false));
    });
  }

  const result = snapshot(accumulator, true);
  if (!result.text && result.thinking.length === 0) {
    throw new Error('Gemini returned an empty response. Try again or raise the max output tokens.');
  }
  onUpdate?.(result);
  return result;
};
