import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { callProvider, setActiveProviderConfig } from '../services/providerClient';
import type { ProviderTextResponse } from '../services/providerClient';
import { supportsGeminiThinking, describeGeminiError } from '../services/providers/geminiAdapter';
import { DEFAULT_PROVIDER_MODELS, INITIAL_AI_PROVIDER_SETTINGS } from '../constants';

const jsonResponse = (payload: unknown) => ({ ok: true, json: () => Promise.resolve(payload) });

const sseResponse = (events: unknown[]) => {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      events.forEach(event => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\r\n\r\n`)));
      controller.close();
    },
  });
  return { ok: true, body, json: vi.fn(), text: () => Promise.resolve('') };
};

describe('Gemini adapter', () => {
  beforeEach(() => {
    setActiveProviderConfig({ providerId: 'gemini', model: 'gemini-flash-latest', apiKey: 'g-key' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('defaults the app to Gemini with the auto-updating free Flash alias', () => {
    console.info('Proves a fresh install targets Gemini and the newest free Flash model alias.');
    expect(INITIAL_AI_PROVIDER_SETTINGS.selectedProvider).toBe('gemini');
    expect(DEFAULT_PROVIDER_MODELS.gemini).toBe('gemini-flash-latest');
  });

  it('builds a native generateContent request with system instruction, roles, JSON mode and header auth', async () => {
    console.info('Proves the request matches the Gemini REST schema and keeps the API key out of the URL.');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await callProvider({
      messages: [
        { role: 'system', content: 'Be terse.' },
        { role: 'system', content: 'KB ref' },
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
        { role: 'user', content: 'Return JSON', attachments: [{ mimeType: 'image/jpeg', data: 'BASE64' }] },
      ],
      responseFormat: 'json',
      maxOutputTokens: 512,
      temperature: 0.2,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent');
    expect(url).not.toContain('key=');
    expect(init.headers).toEqual(expect.objectContaining({ 'x-goog-api-key': 'g-key' }));
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Be terse.\n\nKB ref' }] });
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user']);
    expect(body.contents[2].parts).toEqual([
      { inline_data: { mime_type: 'image/jpeg', data: 'BASE64' } },
      { text: 'Return JSON' },
    ]);
    expect(body.generationConfig).toEqual({ maxOutputTokens: 512, temperature: 0.2, responseMimeType: 'application/json' });
    expect(result).toEqual({ text: '{"ok":true}', thinking: [] });
  });

  it('streams via SSE and separates thought summaries from answer text', async () => {
    console.info('Proves streamed thought parts become a Thinking segment while answer text accumulates separately.');
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        { candidates: [{ content: { parts: [{ text: 'Plan the reply. ', thought: true }] } }] },
        { candidates: [{ content: { parts: [{ text: 'Hel' }] } }] },
        { candidates: [{ content: { parts: [{ text: 'lo' }] }, finishReason: 'STOP' }] },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    const updates: ProviderTextResponse[] = [];
    const result = await callProvider({
      messages: [{ role: 'user', content: 'Say hello' }],
      thinking: { enabled: true },
      onUpdate: update => updates.push(update),
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(':streamGenerateContent?alt=sse');
    expect(JSON.parse(init.body as string).generationConfig.thinkingConfig).toEqual({ includeThoughts: true });
    expect(updates.length).toBeGreaterThanOrEqual(3);
    expect(result.text).toBe('Hello');
    expect(result.thinking).toEqual([{ type: 'thinking', label: 'Thinking', text: 'Plan the reply.' }]);
  });

  it('surfaces blocked prompts as explicit errors instead of an empty answer', async () => {
    console.info('Proves a safety block is reported to the user rather than silently returning nothing.');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ promptFeedback: { blockReason: 'SAFETY' } })));
    await expect(callProvider({ messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/blocked the prompt \(SAFETY\)/);
  });

  it('explains free-tier quota errors (429) with an actionable message', async () => {
    console.info('Proves rate-limit responses tell the user what to do next.');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
      text: () => Promise.resolve(JSON.stringify({ error: { message: 'Quota exceeded' } })),
    }));
    await expect(callProvider({ messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/free-tier quota exceeded.*Quota exceeded/);
    expect(describeGeminiError(404, 'nope').message).toMatch(/model not found/);
  });

  it('requests thoughts only for models that support thinking', () => {
    console.info('Proves Gemma/legacy models never receive a thinkingConfig they would reject.');
    expect(supportsGeminiThinking('gemini-flash-latest')).toBe(true);
    expect(supportsGeminiThinking('gemini-2.5-flash')).toBe(true);
    expect(supportsGeminiThinking('models/gemini-3-pro-preview')).toBe(true);
    expect(supportsGeminiThinking('gemini-2.0-flash')).toBe(false);
    expect(supportsGeminiThinking('gemma-3-27b-it')).toBe(false);
  });
});
