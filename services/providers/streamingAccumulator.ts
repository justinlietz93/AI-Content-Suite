/**
 * Streaming accumulator for incremental (SSE) provider responses.
 *
 * Purpose: merge streamed deltas into a running answer string plus ordered thinking segments so
 * the UI can render partial output while a response is in flight.
 *
 * External dependencies: none (pure data transformation).
 * Fallback semantics: unrecognized delta shapes are walked recursively using the same
 * thinking/JSON hint heuristics as the one-shot collector in `responseNormalizer.ts`.
 * Timeout strategy: not applicable (synchronous, no I/O).
 */
import type { ThinkingSegment } from '../../types';
import type { ProviderTextResponse } from './types';
import { formatThinkingLabel, isJsonHint, isThinkingHint, SKIP_OBJECT_KEYS } from './responseNormalizer';

type StreamingSegmentState = {
  key: string;
  type?: string;
  label: string;
  text: string;
};

export type StreamingAccumulator = {
  text: string;
  thinking: Map<string, StreamingSegmentState>;
  order: string[];
  sequence: number;
};

export const createStreamingAccumulator = (): StreamingAccumulator => ({
  text: '',
  thinking: new Map(),
  order: [],
  sequence: 0,
});

const appendStreamingText = (accumulator: StreamingAccumulator, value: unknown) => {
  if (typeof value !== 'string') {
    return;
  }
  accumulator.text += value;
};

const appendStreamingJson = (accumulator: StreamingAccumulator, value: unknown): boolean => {
  if (value == null) {
    return false;
  }
  if (typeof value === 'string') {
    appendStreamingText(accumulator, value);
    return true;
  }
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized === 'string' && serialized) {
      appendStreamingText(accumulator, serialized);
      return true;
    }
  } catch {
    return false;
  }
  return false;
};

const ensureStreamingSegment = (
  accumulator: StreamingAccumulator,
  hint?: string,
  source?: Record<string, unknown>,
): StreamingSegmentState => {
  const normalizedHint = typeof hint === 'string' ? hint : undefined;
  const labelHint = typeof source?.label === 'string' ? (source.label as string) : undefined;
  const label = formatThinkingLabel(normalizedHint ?? labelHint);

  const identifier =
    (typeof source?.id === 'string' ? (source.id as string) : undefined) ??
    (typeof source?.key === 'string' ? (source.key as string) : undefined) ??
    (Number.isFinite(source?.index) ? String(source?.index) : undefined) ??
    (typeof source?.name === 'string' ? (source.name as string) : undefined);

  const baseKey = `${normalizedHint ?? 'thinking'}::`;
  let key = identifier ? `${baseKey}${identifier}` : undefined;

  if (!key && accumulator.order.length > 0) {
    const lastKey = accumulator.order[accumulator.order.length - 1];
    const lastSegment = accumulator.thinking.get(lastKey);
    if (lastSegment && lastSegment.type === normalizedHint) {
      key = lastKey;
    }
  }

  if (!key) {
    key = `${baseKey}${accumulator.sequence++}`;
  }

  if (!accumulator.thinking.has(key)) {
    accumulator.thinking.set(key, {
      key,
      type: normalizedHint,
      label,
      text: '',
    });
    if (!accumulator.order.includes(key)) {
      accumulator.order.push(key);
    }
  }

  return accumulator.thinking.get(key)!;
};

const appendStreamingThinking = (
  accumulator: StreamingAccumulator,
  value: unknown,
  hint?: string,
  source?: Record<string, unknown>,
) => {
  if (typeof value !== 'string') {
    return;
  }
  const segment = ensureStreamingSegment(accumulator, hint, source);
  segment.text += value;
};

export const collectStreamingParts = (
  value: unknown,
  accumulator: StreamingAccumulator,
  hint?: string,
  source?: Record<string, unknown>,
) => {
  if (value == null) {
    return;
  }

  if (typeof value === 'string') {
    if (isThinkingHint(hint)) {
      appendStreamingThinking(accumulator, value, hint, source);
    } else {
      appendStreamingText(accumulator, value);
    }
    return;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    if (!isThinkingHint(hint)) {
      appendStreamingText(accumulator, String(value));
    }
    return;
  }

  if (Array.isArray(value)) {
    if (isJsonHint(hint) && appendStreamingJson(accumulator, value)) {
      return;
    }
    value.forEach((item) => {
      const nestedSource =
        item && typeof item === 'object' ? (item as Record<string, unknown>) : undefined;
      collectStreamingParts(item, accumulator, hint, nestedSource);
    });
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
      if (appendStreamingJson(accumulator, objectValue)) {
        return;
      }
    }

    if (typeof objectValue.text === 'string') {
      if (isThinkingHint(typeHint)) {
        appendStreamingThinking(accumulator, objectValue.text, typeHint, objectValue);
      } else {
        appendStreamingText(accumulator, objectValue.text);
      }
      handledKeys.add('text');
    }

    if (typeof objectValue.output_text === 'string') {
      if (isThinkingHint(typeHint)) {
        appendStreamingThinking(accumulator, objectValue.output_text, typeHint, objectValue);
      } else {
        appendStreamingText(accumulator, objectValue.output_text);
      }
      handledKeys.add('output_text');
    }

    if (typeof objectValue.message === 'string') {
      if (isThinkingHint(typeHint)) {
        appendStreamingThinking(accumulator, objectValue.message, typeHint, objectValue);
      } else {
        appendStreamingText(accumulator, objectValue.message);
      }
      handledKeys.add('message');
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'json')) {
      if (appendStreamingJson(accumulator, objectValue.json)) {
        handledKeys.add('json');
      }
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'parsed')) {
      if (appendStreamingJson(accumulator, objectValue.parsed)) {
        handledKeys.add('parsed');
      }
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'response_json')) {
      if (appendStreamingJson(accumulator, objectValue.response_json)) {
        handledKeys.add('response_json');
      }
    }

    if (Object.prototype.hasOwnProperty.call(objectValue, 'arguments')) {
      if (appendStreamingJson(accumulator, objectValue.arguments)) {
        handledKeys.add('arguments');
      }
    }

    Object.entries(objectValue).forEach(([key, nestedValue]) => {
      if (handledKeys.has(key) || SKIP_OBJECT_KEYS.has(key)) {
        return;
      }
      const nextHint = isThinkingHint(key) ? key : typeHint;
      const nestedSource =
        nestedValue && typeof nestedValue === 'object'
          ? (nestedValue as Record<string, unknown>)
          : undefined;
      collectStreamingParts(nestedValue, accumulator, nextHint, nestedSource);
    });
  }
};

const buildStreamingSegments = (accumulator: StreamingAccumulator, trim = false): ThinkingSegment[] =>
  accumulator.order
    .map((key) => accumulator.thinking.get(key))
    .filter((segment): segment is StreamingSegmentState => Boolean(segment))
    .map((segment) => ({
      type: segment.type,
      label: segment.label,
      text: trim ? segment.text.trim() : segment.text,
    }))
    .filter((segment) => (trim ? segment.text.length > 0 : true));

export const snapshotStreamingUpdate = (
  accumulator: StreamingAccumulator,
  trim = false,
): ProviderTextResponse => ({
  text: trim ? accumulator.text.trim() : accumulator.text,
  thinking: buildStreamingSegments(accumulator, trim),
});

