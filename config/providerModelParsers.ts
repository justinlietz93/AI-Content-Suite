/**
 * Parsers that turn provider "list models" payloads into `ModelOption` entries.
 *
 * Purpose: keep vendor-specific response shapes out of `providerConfig.ts`. Each parser tolerates
 * malformed payloads by returning an empty list, which makes the registry fall back to the
 * configured fallback models.
 *
 * External dependencies: none (pure data transformation).
 * Fallback semantics: invalid entries are skipped; output is de-duplicated and sorted by label.
 * Timeout strategy: not applicable (synchronous, no I/O).
 */
import type { ModelOption } from '../types';

const normalizeModelOption = (model: ModelOption): ModelOption | null => {
  if (!model || typeof model.id !== 'string') {
    return null;
  }
  const trimmedId = model.id.trim();
  if (!trimmedId) {
    return null;
  }
  const trimmedLabel = typeof model.label === 'string' && model.label.trim().length > 0
    ? model.label.trim()
    : trimmedId;
  const description = typeof model.description === 'string' && model.description.trim().length > 0
    ? model.description.trim()
    : undefined;
  return { id: trimmedId, label: trimmedLabel, description };
};

const dedupeModels = (models: ModelOption[]): ModelOption[] => {
  const seen = new Map<string, ModelOption>();
  models.forEach(model => {
    const normalized = normalizeModelOption(model);
    if (!normalized) {
      return;
    }
    if (!seen.has(normalized.id)) {
      seen.set(normalized.id, normalized);
    }
  });
  return Array.from(seen.values());
};

const sortModels = (models: ModelOption[]): ModelOption[] => {
  return [...models].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
};

const isLikelyOpenAIChatModel = (modelId: string): boolean => {
  const normalized = modelId.toLowerCase();
  return (
    normalized.startsWith('gpt') ||
    normalized.startsWith('o1') ||
    normalized.startsWith('o3') ||
    normalized.startsWith('o4') ||
    normalized.includes('chat')
  );
};

export const parseOpenAIModels = (payload: unknown): ModelOption[] => {
  const data = (payload as { data?: Array<{ id?: string; owned_by?: string }> })?.data;
  if (!Array.isArray(data)) {
    return [];
  }
  const models = data
    .filter(item => item && typeof item.id === 'string' && isLikelyOpenAIChatModel(item.id))
    .map(item => ({
      id: item.id as string,
      label: item.id as string,
      description: item.owned_by ? `Owned by ${item.owned_by}` : undefined,
    }));
  return sortModels(dedupeModels(models));
};

export const parseOpenRouterModels = (payload: unknown): ModelOption[] => {
  const data = (payload as { data?: Array<{ id?: string; name?: string; description?: string }> })?.data;
  if (!Array.isArray(data)) {
    return [];
  }
  const models = data
    .filter(item => item && typeof item.id === 'string')
    .map(item => ({
      id: item.id as string,
      label: item.name && item.name.trim().length > 0 ? item.name : (item.id as string),
      description: item.description,
    }));
  return sortModels(dedupeModels(models));
};

export const parseXaiModels = (payload: unknown): ModelOption[] => {
  const data = (payload as { data?: Array<{ id?: string; display_name?: string }> })?.data;
  if (!Array.isArray(data)) {
    return [];
  }
  return sortModels(dedupeModels(
    data
      .filter(item => item && typeof item.id === 'string')
      .map(item => ({
        id: item.id as string,
        label: item.display_name && item.display_name.trim().length > 0 ? item.display_name : (item.id as string),
      })),
  ));
};

export const parseDeepSeekModels = (payload: unknown): ModelOption[] => {
  const data = (payload as { data?: Array<{ id?: string; description?: string }> })?.data;
  if (!Array.isArray(data)) {
    return [];
  }
  return sortModels(dedupeModels(
    data
      .filter(item => item && typeof item.id === 'string')
      .map(item => ({
        id: item.id as string,
        label: item.id as string,
        description: item.description,
      })),
  ));
};

export const parseAnthropicModels = (payload: unknown): ModelOption[] => {
  const data = (payload as { data?: Array<{ id?: string; display_name?: string; description?: string }> })?.data;
  if (!Array.isArray(data)) {
    return [];
  }
  return sortModels(dedupeModels(
    data
      .filter(item => item && typeof item.id === 'string')
      .map(item => ({
        id: item.id as string,
        label: item.display_name && item.display_name.trim().length > 0 ? item.display_name : (item.id as string),
        description: item.description,
      })),
  ));
};

export const parseOllamaModels = (payload: unknown): ModelOption[] => {
  const models = (payload as { models?: Array<{ name?: string; details?: { family?: string } }> })?.models;
  if (!Array.isArray(models)) {
    return [];
  }
  return sortModels(dedupeModels(
    models
      .filter(item => item && typeof item.name === 'string')
      .map(item => ({
        id: item.name as string,
        label: item.name as string,
        description: item.details?.family,
      })),
  ));
};

/**
 * Parses the Gemini `models.list` payload, keeping only text-generation models (those that
 * support `generateContent`) and dropping embedding, image, TTS, and live/audio-only variants.
 */
export const parseGeminiModels = (payload: unknown): ModelOption[] => {
  const models = (payload as {
    models?: Array<{
      name?: string;
      displayName?: string;
      description?: string;
      supportedGenerationMethods?: string[];
    }>;
  })?.models;
  if (!Array.isArray(models)) {
    return [];
  }
  const excluded = /(embedding|imagen|image|tts|native-audio|live|veo|aqa|robotics|computer-use)/i;
  // The auto-updating aliases are always offered (and the default stays selectable) even if a
  // models.list response omits them.
  const aliases: ModelOption[] = [
    { id: 'gemini-flash-latest', label: 'gemini-flash-latest', description: 'Newest Gemini Flash (free tier)' },
    { id: 'gemini-flash-lite-latest', label: 'gemini-flash-lite-latest', description: 'Newest Flash-Lite (free tier)' },
  ];
  return sortModels(dedupeModels([
    ...models
      .filter(item => item && typeof item.name === 'string')
      .filter(item => !Array.isArray(item.supportedGenerationMethods)
        || item.supportedGenerationMethods.includes('generateContent'))
      .map(item => ({ ...item, id: (item.name as string).replace(/^models\//, '') }))
      .filter(item => !excluded.test(item.id))
      .map(item => ({
        id: item.id,
        label: item.displayName && item.displayName.trim().length > 0 ? `${item.displayName} (${item.id})` : item.id,
        description: item.description,
      })),
    ...aliases,
  ]));
};
