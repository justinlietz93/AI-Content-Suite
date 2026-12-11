/**
 * Adapter for the Anthropic Messages API.
 *
 * Purpose: translate the provider-agnostic call context into a `/v1/messages` request and
 * normalize the content blocks (text and thinking) that come back.
 *
 * External dependencies: HTTPS `fetch` to `api.anthropic.com`.
 * Fallback semantics: all system messages (base instruction plus retrieved knowledge-base context)
 * are concatenated into the single `system` field the API accepts. Images are sent as base64
 * `image` blocks.
 * Timeout strategy: no fixed timeout; cancellation is via the caller's `AbortSignal`.
 */
import { GENERATION_DEFAULTS } from '../../config/generationConfig';
import { ANTHROPIC_API_VERSION } from '../../config/providerConfig';
import type { AdapterCallContext, ProviderAttachment, ProviderTextResponse } from './types';
import { describeAttachmentsAsText } from './types';
import { collectNormalizedParts, createCollector, extractFirstNonEmpty, finalizeCollector } from './responseNormalizer';

const isAnthropicMedia = (item: ProviderAttachment): boolean =>
  item.mimeType === 'application/pdf' || /^image\/(png|jpeg|gif|webp)$/.test(item.mimeType);

const textBlock = (text: string) => (text ? [{ type: 'text', text }] : []);

/** Anthropic caps temperature at 1.0, whereas the app's slider allows up to 2.0. */
const ANTHROPIC_MAX_TEMPERATURE = 1;

/**
 * Builds the Messages API request body.
 *
 * @param context - Resolved call context.
 * @returns A plain object ready for `JSON.stringify`.
 */
export const buildAnthropicBody = (context: AdapterCallContext): Record<string, unknown> => {
  const { messages, model, maxOutputTokens, temperature, defaultMaxOutputTokens } = context;
  const systemText = messages
    .filter(msg => msg.role === 'system')
    .map(msg => msg.content.trim())
    .filter(Boolean)
    .join('\n\n');

  const conversation = messages
    .filter(msg => msg.role !== 'system')
    .map(msg => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: [
        ...(msg.role === 'user'
          ? (msg.attachments ?? []).filter(isAnthropicMedia).map(item => ({
              type: item.mimeType === 'application/pdf' ? 'document' : 'image',
              source: { type: 'base64', media_type: item.mimeType, data: item.data },
            }))
          : []),
        ...textBlock(msg.content + describeAttachmentsAsText((msg.attachments ?? []).filter(item => !isAnthropicMedia(item) || msg.role !== 'user'))),
      ],
    }));

  const resolvedTemperature = typeof temperature === 'number' ? temperature : GENERATION_DEFAULTS.temperature;
  const body: Record<string, unknown> = {
    model,
    max_tokens: typeof maxOutputTokens === 'number' ? Math.max(1, Math.round(maxOutputTokens)) : defaultMaxOutputTokens,
    temperature: Math.min(Math.max(resolvedTemperature, 0), ANTHROPIC_MAX_TEMPERATURE),
    messages: conversation,
  };
  if (systemText) {
    body.system = systemText;
  }
  return body;
};

/**
 * Sends a Messages API request and normalizes the response.
 *
 * @param context - Resolved call context; `apiKey` is required.
 * @returns Normalized answer text and thinking segments.
 * @throws Error on non-2xx responses or when no text/thinking is returned; `AbortError` on cancel.
 * @remarks Side effects: network I/O; calls `context.onUpdate` once with the final result.
 */
export const callAnthropic = async (context: AdapterCallContext): Promise<ProviderTextResponse> => {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': context.apiKey ?? '',
      'anthropic-version': ANTHROPIC_API_VERSION,
      // Required for calls made directly from a browser; without it the CORS preflight fails.
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(buildAnthropicBody(context)),
    signal: context.signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Anthropic request failed (${response.status}): ${errorText || response.statusText}`);
  }

  const data = await response.json();
  const collector = createCollector();
  collectNormalizedParts(data?.content, collector);
  const result = finalizeCollector(collector, extractFirstNonEmpty([data?.content]));
  if (!result.text && result.thinking.length === 0) {
    throw new Error('Anthropic did not return a textual response.');
  }
  context.onUpdate?.(result);
  return result;
};
