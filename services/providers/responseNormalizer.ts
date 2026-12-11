/**
 * Response normalization helpers shared by every provider adapter.
 *
 * Purpose: convert heterogeneous provider payloads (OpenAI-style choices, Anthropic content
 * blocks, nested reasoning/thinking structures, JSON-mode objects) into a single
 * `ProviderTextResponse` with plain answer text and labelled thinking segments. Contains both a
 * one-shot collector (non-streaming responses) and a streaming accumulator (SSE deltas).
 *
 * External dependencies: none (pure data transformation).
 * Fallback semantics: unknown shapes are walked recursively; strings under keys that look like
 * reasoning/thinking are classified as thinking, everything else as answer text.
 * Timeout strategy: not applicable (synchronous, no I/O).
 */
import type { ThinkingSegment } from '../../types';
import type { ProviderTextResponse } from './types';

const THINKING_HINT_KEYWORDS = ['reason', 'think', 'analysis', 'chain', 'deliberat', 'scratchpad', 'plan', 'inner', 'cot', 'reflect'];
const JSON_HINT_KEYWORDS = ['json', 'schema', 'structured'];
const THINKING_LABEL_ALIASES: Record<string, string> = {
  cot: 'Chain of Thought',
  'chain_of_thought': 'Chain of Thought',
  'chain-of-thought': 'Chain of Thought',
  reasoning: 'Reasoning',
  reason: 'Reasoning',
  analysis: 'Analysis',
  deliberate: 'Deliberation',
  deliberation: 'Deliberation',
  reflection: 'Reflection',
  scratchpad: 'Scratchpad',
  plan: 'Plan',
  'inner_monologue': 'Inner Monologue',
  'inner-monologue': 'Inner Monologue',
};

export type NormalizedCollector = {
  textParts: string[];
  thinkingSegments: ThinkingSegment[];
};

export const createCollector = (): NormalizedCollector => ({ textParts: [], thinkingSegments: [] });

export const isThinkingHint = (value?: string): boolean => {
  if (!value) return false;
  const normalized = value.toLowerCase();
  return THINKING_HINT_KEYWORDS.some((keyword) => normalized.includes(keyword));
};

export const isJsonHint = (value?: string): boolean => {
  if (!value) {
    return false;
  }
  const normalized = value.toLowerCase();
  return JSON_HINT_KEYWORDS.some((keyword) => normalized.includes(keyword));
};

export const formatThinkingLabel = (hint?: string): string => {
  if (!hint) return 'Thinking';
  const normalizedKey = hint.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  if (THINKING_LABEL_ALIASES[normalizedKey]) {
    return THINKING_LABEL_ALIASES[normalizedKey];
  }
  const cleaned = hint.replace(/[^a-zA-Z0-9_\s-]+/g, ' ').trim();
  if (!cleaned) {
    return 'Thinking';
  }
  return cleaned
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(' ');
};

const pushText = (collector: NormalizedCollector, value: unknown) => {
  if (typeof value !== 'string') return;
  const trimmed = value.trim();
  if (!trimmed) return;
  collector.textParts.push(trimmed);
};

const pushThinking = (collector: NormalizedCollector, value: unknown, hint?: string) => {
  if (typeof value !== 'string') return;
  const trimmed = value.trim();
  if (!trimmed) return;
  const normalizedHint = hint?.toLowerCase();
  collector.thinkingSegments.push({
    type: normalizedHint,
    label: formatThinkingLabel(normalizedHint ?? hint),
    text: trimmed,
  });
};

const pushJsonLike = (collector: NormalizedCollector, value: unknown): boolean => {
  if (value == null) {
    return false;
  }
  if (typeof value === 'string') {
    pushText(collector, value);
    return true;
  }
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== 'string' || serialized.trim() === '') {
      return false;
    }
    pushText(collector, serialized);
    return true;
  } catch {
    return false;
  }
};

export const SKIP_OBJECT_KEYS = new Set([
  'id',
  'index',
  'finish_reason',
  'logprobs',
  'usage',
  'role',
  'model',
  'object',
  'created',
  'prompt_filter_results',
]);

export const collectNormalizedParts = (value: unknown, collector: NormalizedCollector, hint?: string) => {
  if (value == null) {
    return;
  }

  if (typeof value === 'string') {
    if (isThinkingHint(hint)) {
      pushThinking(collector, value, hint);
    } else {
      pushText(collector, value);
    }
    return;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    if (!isThinkingHint(hint)) {
      pushText(collector, String(value));
    }
    return;
  }

  if (Array.isArray(value)) {
    if (isJsonHint(hint) && pushJsonLike(collector, value)) {
      return;
    }
    value.forEach((item) => collectNormalizedParts(item, collector, hint));
    return;
  }

  if (typeof value === 'object') {
    const objectValue = value as Record<string, unknown>;
    const typeHint = typeof objectValue.type === 'string' ? (objectValue.type as string) : hint;
    const handledKeys = new Set<string>(['type']);

    const hasStructuredPayload =
      Object.prototype.hasOwnProperty.call(objectValue, 'json') ||
      Object.prototype.hasOwnProperty.call(objectValue, 'parsed') ||
      Object.prototype.hasOwnProperty.call(objectValue, 'response_json') ||
      Object.prototype.hasOwnProperty.call(objectValue, 'arguments');

    if (isJsonHint(typeHint) && !hasStructuredPayload) {
      if (pushJsonLike(collector, objectValue)) {
        return;
      }
    }

    if (typeof objectValue.text === 'string') {
      if (isThinkingHint(typeHint)) {
        pushThinking(collector, objectValue.text, typeHint);
      } else {
        pushText(collector, objectValue.text);
      }
      handledKeys.add('text');
    }

    if (typeof objectValue.output_text === 'string') {
      if (isThinkingHint(typeHint)) {
        pushThinking(collector, objectValue.output_text, typeHint);
      } else {
        pushText(collector, objectValue.output_text);
      }
      handledKeys.add('output_text');
    }

    if (typeof objectValue.message === 'string') {
      if (isThinkingHint(typeHint)) {
        pushThinking(collector, objectValue.message, typeHint);
      } else {
        pushText(collector, objectValue.message);
      }
      handledKeys.add('message');
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'json')) {
      if (pushJsonLike(collector, objectValue.json)) {
        handledKeys.add('json');
      }
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'parsed')) {
      if (pushJsonLike(collector, objectValue.parsed)) {
        handledKeys.add('parsed');
      }
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'response_json')) {
      if (pushJsonLike(collector, objectValue.response_json)) {
        handledKeys.add('response_json');
      }
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'arguments')) {
      if (pushJsonLike(collector, objectValue.arguments)) {
        handledKeys.add('arguments');
      }
    }

    Object.entries(objectValue).forEach(([key, nestedValue]) => {
      if (handledKeys.has(key) || SKIP_OBJECT_KEYS.has(key)) {
        return;
      }
      const nextHint = isThinkingHint(key) ? key : typeHint;
      collectNormalizedParts(nestedValue, collector, nextHint);
    });
  }
};

const dedupeThinkingSegments = (segments: ThinkingSegment[]): ThinkingSegment[] => {
  const seen = new Set<string>();
  return segments
    .map((segment) => ({ ...segment, text: segment.text.trim() }))
    .filter((segment) => {
      if (!segment.text) return false;
      const key = `${segment.type ?? 'thinking'}::${segment.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

export const finalizeCollector = (collector: NormalizedCollector, fallback?: string): ProviderTextResponse => {
  const textParts = collector.textParts.map((part) => part.trim()).filter(Boolean);
  let text = textParts.join('\n\n');
  if (!text && fallback && fallback.trim()) {
    text = fallback.trim();
  }
  return {
    text,
    thinking: dedupeThinkingSegments(collector.thinkingSegments),
  };
};

export const extractFirstNonEmpty = (candidates: unknown[]): string | undefined => {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed) {
        return trimmed;
      }
    } else if (Array.isArray(candidate)) {
      const joined = candidate
        .map((item) => {
          if (typeof item === 'string') return item;
          if (item && typeof item === 'object' && typeof (item as any).text === 'string') {
            return (item as any).text;
          }
          return '';
        })
        .filter(Boolean)
        .join('\n\n')
        .trim();
      if (joined) {
        return joined;
      }
    } else if (candidate && typeof candidate === 'object' && typeof (candidate as any).text === 'string') {
      const trimmed = ((candidate as any).text as string).trim();
      if (trimmed) {
        return trimmed;
      }
    }
  }
  return undefined;
};
