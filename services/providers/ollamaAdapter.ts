/**
 * Adapter for a local Ollama server (`/api/generate`).
 *
 * Purpose: flatten the conversation into a single prompt for Ollama's generate endpoint and return
 * the completion.
 *
 * External dependencies: HTTP `fetch` to the local Ollama daemon (default `127.0.0.1:11434`).
 * Fallback semantics: image attachments are forwarded via the `images` field (used by vision
 * models, ignored by text-only models). JSON mode maps to Ollama's `format: "json"`.
 * Timeout strategy: no fixed timeout; cancellation is via the caller's `AbortSignal`.
 */
import type { AdapterCallContext, ProviderTextResponse } from './types';

export const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

/**
 * Sends a generate request to Ollama.
 *
 * @param context - Resolved call context.
 * @returns The completion text (Ollama's generate endpoint returns no separate thinking).
 * @throws Error on non-2xx responses or a malformed payload; `AbortError` on cancellation.
 * @remarks Side effects: local network I/O; calls `context.onUpdate` once with the final result.
 */
export const callOllama = async (context: AdapterCallContext): Promise<ProviderTextResponse> => {
  const { messages, model, maxOutputTokens, temperature, responseFormat, defaultMaxOutputTokens, signal } = context;
  const systemMessages = messages.filter(msg => msg.role === 'system');
  const conversation = messages.filter(msg => msg.role !== 'system');

  const promptSections: string[] = [];
  if (systemMessages.length > 0) {
    promptSections.push(`System:\n${systemMessages.map(msg => msg.content).join('\n\n')}`);
  }
  conversation.forEach(msg => {
    promptSections.push(`${msg.role === 'assistant' ? 'Assistant' : 'User'}: ${msg.content}`);
  });
  promptSections.push('Assistant:');

  const images = conversation.flatMap(msg => (msg.attachments ?? [])
    .filter(item => item.mimeType.startsWith('image/'))
    .map(item => item.data));

  const body: Record<string, unknown> = {
    model,
    prompt: promptSections.join('\n\n'),
    stream: false,
    options: {
      num_predict: typeof maxOutputTokens === 'number' ? maxOutputTokens : defaultMaxOutputTokens,
      ...(typeof temperature === 'number' ? { temperature } : {}),
    },
  };
  if (images.length > 0) {
    body.images = images;
  }
  if (responseFormat === 'json') {
    body.format = 'json';
  }

  const response = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Ollama request failed (${response.status}): ${errorText || response.statusText}`);
  }

  const data = await response.json();
  if (!data || typeof data.response !== 'string') {
    throw new Error('Ollama did not return a textual response.');
  }
  const result: ProviderTextResponse = { text: data.response, thinking: [] };
  context.onUpdate?.(result);
  return result;
};
