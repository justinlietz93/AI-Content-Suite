import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { callProvider, setActiveProviderConfig } from '../services/providerClient';
import type { ProviderTextResponse } from '../services/providerClient';
import { GENERATION_DEFAULTS } from '../config/generationConfig';

const createFetchResponse = (payload: unknown) => ({
  ok: true,
  json: () => Promise.resolve(payload),
});

describe('providerClient', () => {
  beforeEach(() => {
    setActiveProviderConfig({ providerId: 'openai', model: 'gpt-4o-mini', apiKey: 'test-key' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends OpenAI reasoning-model parameters (max_completion_tokens, reasoning_effort, no temperature)', async () => {
    console.info('Proves gpt-5/o-series requests use the parameters the Chat Completions API accepts for reasoning models.');
    setActiveProviderConfig({ providerId: 'openai', model: 'gpt-5.1-mini', apiKey: 'test-key' });
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({ choices: [{ message: { content: 'ok' } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await callProvider({
      messages: [{ role: 'user', content: 'Hello' }],
      maxOutputTokens: 2048,
      temperature: 0.5,
      reasoning: { enabled: true, effort: 'high', budgetTokens: 900 },
      thinking: { enabled: true, budgetTokens: 400 },
    });

    const [, requestInit] = fetchMock.mock.calls[0];
    const payload = JSON.parse((requestInit as RequestInit).body as string);
    expect(payload.max_completion_tokens).toBe(2048);
    expect(payload.reasoning_effort).toBe('high');
    expect(payload).not.toHaveProperty('temperature');
    expect(payload).not.toHaveProperty('max_tokens');
    expect(payload).not.toHaveProperty('max_output_tokens');
    expect(payload).not.toHaveProperty('reasoning');
    expect(payload).not.toHaveProperty('thinking');
  });

  it('applies the default reasoning effort when overrides are omitted', async () => {
    console.info('Proves reasoning models get the default effort and token ceiling when the caller passes nothing.');
    setActiveProviderConfig({ providerId: 'openai', model: 'o4-mini', apiKey: 'test-key' });
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({ choices: [{ message: { content: 'ack' } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await callProvider({ messages: [{ role: 'user', content: 'Ping' }] });

    const [, requestInit] = fetchMock.mock.calls[0];
    const payload = JSON.parse((requestInit as RequestInit).body as string);
    expect(payload.max_completion_tokens).toBe(GENERATION_DEFAULTS.maxOutputTokens);
    expect(payload.reasoning_effort).toBe(GENERATION_DEFAULTS.reasoningEffort);
  });

  it('defaults to standard parameters for non-reasoning OpenAI models', async () => {
    console.info('Proves standard OpenAI chat models receive temperature and a token ceiling but no reasoning fields.');
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({ choices: [{ message: { content: 'ok' } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await callProvider({ messages: [{ role: 'user', content: 'Hello there' }] });

    const [, requestInit] = fetchMock.mock.calls[0];
    const payload = JSON.parse((requestInit as RequestInit).body as string);
    expect(payload.max_completion_tokens).toBe(GENERATION_DEFAULTS.maxOutputTokens);
    expect(payload.temperature).toBe(GENERATION_DEFAULTS.temperature);
    expect(payload).not.toHaveProperty('reasoning_effort');
  });

  it('uses max_tokens and OpenRouter reasoning control for OpenRouter', async () => {
    console.info('Proves OpenRouter gets its own dialect: max_tokens plus reasoning.effort only when reasoning is enabled.');
    setActiveProviderConfig({ providerId: 'openrouter', model: 'openai/gpt-5', apiKey: 'test-key' });
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({ choices: [{ message: { content: 'ok' } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await callProvider({
      messages: [{ role: 'user', content: 'Hi' }],
      maxOutputTokens: 100,
      reasoning: { enabled: true, effort: 'low' },
    });

    const payload = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(payload.max_tokens).toBe(100);
    expect(payload.reasoning).toEqual({ effort: 'low' });
  });

  it('sends image attachments as image_url data URLs to vision-capable providers', async () => {
    console.info('Proves uploaded images reach OpenAI as real image content instead of a base64 text preview.');
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({ choices: [{ message: { content: 'a cat' } }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await callProvider({
      messages: [{ role: 'user', content: 'What is this?', attachments: [{ mimeType: 'image/png', data: 'AAAA' }] }],
    });

    const payload = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(payload.messages[0].content).toEqual([
      { type: 'text', text: 'What is this?' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);
  });

  it('merges every system message for Anthropic and never sends response_format', async () => {
    console.info('Proves knowledge-base context (second system message) reaches Claude and no unsupported field is sent.');
    setActiveProviderConfig({ providerId: 'anthropic', model: 'claude-test', apiKey: 'test-key' });
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({ content: [{ type: 'text', text: 'done' }] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await callProvider({
      messages: [
        { role: 'system', content: 'Base instruction' },
        { role: 'system', content: 'KB context' },
        { role: 'user', content: 'Q' },
      ],
      responseFormat: 'json',
      temperature: 1.8,
    });

    const [, requestInit] = fetchMock.mock.calls[0];
    const payload = JSON.parse((requestInit as RequestInit).body as string);
    expect(payload.system).toBe('Base instruction\n\nKB context');
    expect(payload).not.toHaveProperty('response_format');
    expect(payload.temperature).toBe(1);
    expect((requestInit as RequestInit).headers).toEqual(
      expect.objectContaining({ 'anthropic-dangerous-direct-browser-access': 'true' }),
    );
    expect(result.text).toBe('done');
  });

  it('returns json text when the provider responds with a json_object string payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({
        choices: [
          {
            message: {
              content: [
                {
                  type: 'json_object',
                  json: '{"suggestions":["alpha","beta"]}',
                },
              ],
            },
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await callProvider({
      messages: [{ role: 'user', content: 'Provide options' }],
      responseFormat: 'json',
    });

    expect(result.text).toBe('{"suggestions":["alpha","beta"]}');
    expect(result.thinking).toEqual([]);
  });

  it('stringifies structured json payloads when the provider returns an object value', async () => {
    const jsonPayload = { steps: ['draft', 'review', 'publish'] };
    const fetchMock = vi.fn().mockResolvedValue(
      createFetchResponse({
        choices: [
          {
            message: {
              content: [
                {
                  type: 'json_object',
                  json: jsonPayload,
                },
              ],
            },
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await callProvider({
      messages: [{ role: 'user', content: 'Outline the workflow' }],
      responseFormat: 'json',
    });

    expect(result.text).toBe(JSON.stringify(jsonPayload));
    expect(result.thinking).toEqual([]);
  });

  it('streams partial updates when a streaming callback is provided', async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"choices":[{"delta":{"content":[{"type":"text","text":"Hel"}]}}]}' + '\n\n',
      'data: {"choices":[{"delta":{"content":[{"type":"text","text":"lo"}]}}]}' + '\n\n',
      'data: {"choices":[{"delta":{"thinking":[{"type":"reasoning","text":"First"}]}}]}' + '\n\n',
      'data: [DONE]' + '\n\n',
    ];

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
        controller.close();
      },
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: stream,
      headers: new Headers(),
      text: () => Promise.resolve(''),
      json: vi.fn(),
    });
    vi.stubGlobal('fetch', fetchMock);

    const updates: ProviderTextResponse[] = [];
    const result = await callProvider({
      messages: [{ role: 'user', content: 'Stream example' }],
      onUpdate: (update) => {
        updates.push(update);
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestInit = fetchMock.mock.calls[0][1] as RequestInit;
    const payload = JSON.parse((requestInit.body as string) ?? '{}');
    expect(payload.stream).toBe(true);
    expect(updates.length).toBeGreaterThan(0);
    expect(updates[updates.length - 1].text).toBe('Hello');
    expect(result.text).toBe('Hello');
    expect(result.thinking).toEqual([
      { label: 'Reasoning', text: 'First', type: 'reasoning' },
    ]);
  });
});
