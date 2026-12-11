import { describe, it, expect } from 'vitest';
import { resolveProviderSelection } from '../utils/providerSettings';
import { renderMarkdownToSafeHtml, escapeHtml } from '../utils/safeMarkdown';
import { cleanAndParseJson } from '../utils/jsonUtils';
import { getButtonText } from '../constants/uiConstants';
import { parseGeminiModels } from '../config/providerModelParsers';

describe('provider selection per feature', () => {
  it('never pairs an override provider with the global provider\'s model', () => {
    console.info('Proves a Gemini override without a model uses the Gemini default, not the global OpenAI model.');
    const selection = resolveProviderSelection(
      {
        selectedProvider: 'openai',
        selectedModel: 'gpt-4o-mini',
        featureModelPreferences: { chat: { provider: 'gemini', model: '' } },
      },
      'chat',
    );
    expect(selection).toEqual({ providerId: 'gemini', model: 'gemini-flash-latest' });
  });

  it('reuses the global model when the override names the same provider', () => {
    console.info('Proves an override on the same provider keeps the user-chosen global model.');
    expect(resolveProviderSelection(
      { selectedProvider: 'gemini', selectedModel: 'gemini-flash-lite-latest', featureModelPreferences: { chat: { provider: 'gemini', model: '' } } },
      'chat',
    )).toEqual({ providerId: 'gemini', model: 'gemini-flash-lite-latest' });
  });
});

describe('markdown sanitization', () => {
  it('strips script and event-handler injection from model output', () => {
    console.info('Proves prompt-injected HTML in AI output cannot execute script in the app.');
    globalThis.marked = { parse: (md: string) => md } as never;
    const html = renderMarkdownToSafeHtml('<img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">x</a>ok');
    expect(html).not.toMatch(/onerror|<script|javascript:/i);
    expect(html).toContain('ok');
    expect(escapeHtml('<b>"&\'')).toBe('&lt;b&gt;&quot;&amp;&#39;');
  });
});

describe('misc regressions', () => {
  it('labels the submit button with the file count, not the File array', () => {
    console.info('Proves the button reads "Summarize 2 file(s)" instead of stringifying File objects.');
    expect(getButtonText('technical', 2, '', '', '', '', '', '')).toBe('Summarize 2 file(s)');
  });

  it('parses JSON wrapped in prose when no code fence is present', () => {
    console.info('Proves JSON extraction tolerates models that add a sentence before the payload.');
    expect(cleanAndParseJson<string[]>('Here you go:\n["a","b"]\nThanks')).toEqual(['a', 'b']);
  });

  it('keeps only text-generation Gemini models from the models.list payload', () => {
    console.info('Proves the Gemini model picker hides embedding/TTS/image models and strips the models/ prefix.');
    const models = parseGeminiModels({
      models: [
        { name: 'models/gemini-flash-latest', displayName: 'Gemini Flash Latest', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-2.5-flash-preview-tts', supportedGenerationMethods: ['generateContent'] },
      ],
    });
    expect(models.map(model => model.id).sort()).toEqual(['gemini-flash-latest', 'gemini-flash-lite-latest']);
  });
});

describe('per-run provider pinning', () => {
  it('keeps a run on the provider it started with after the global config changes', async () => {
    console.info('Proves switching tools mid-run (which changes the global config) cannot redirect an in-flight job.');
    const { bindProviderConfigToSignal, callProvider, setActiveProviderConfig } = await import('../services/providerClient');
    const { vi } = await import('vitest');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    bindProviderConfigToSignal(controller.signal, { providerId: 'gemini', model: 'gemini-flash-lite-latest', apiKey: 'g' });
    setActiveProviderConfig({ providerId: 'openai', model: 'gpt-4o-mini', apiKey: 'o' });

    await callProvider({ messages: [{ role: 'user', content: 'hi' }], signal: controller.signal });
    expect(fetchMock.mock.calls[0][0]).toContain('/models/gemini-flash-lite-latest:generateContent');
    vi.unstubAllGlobals();
  });
});

describe('PDF text layer', () => {
  it('joins pdf.js text items using end-of-line flags', async () => {
    console.info('Proves embedded PDF text is reassembled into lines without OCR.');
    const { textItemsToString } = await import('../services/ocrService');
    expect(textItemsToString([{ str: 'Hello', hasEOL: false }, { str: ' world', hasEOL: true }, { str: 'Line 2' }]))
      .toBe('Hello world\nLine 2');
  });
});
