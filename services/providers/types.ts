/**
 * Shared contracts for the provider adapter layer.
 *
 * Purpose: define the provider-agnostic request/response DTOs used by `providerClient.ts` and each
 * adapter under `services/providers/`. Keeping them here prevents circular imports between the
 * dispatcher and the adapters.
 *
 * External dependencies: none.
 * Fallback semantics: not applicable (type-only module plus one constant).
 * Timeout strategy: not applicable; cancellation is carried by `AbortSignal` on each call.
 */
import type { ThinkingSegment } from '../../types';
import type { ReasoningEffortLevel } from '../../config/generationConfig';

export type ResponseFormat = 'text' | 'json';

/**
 * Binary attachment (currently images) forwarded to providers that accept inline media.
 * `data` is raw base64 without a `data:` prefix.
 */
export interface ProviderAttachment {
  mimeType: string;
  data: string;
}

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  /** Optional inline media. Adapters without media support describe it as text instead. */
  attachments?: ProviderAttachment[];
}

export type ProviderMessages = ProviderMessage[];

export interface ReasoningBehavior {
  enabled?: boolean;
  effort?: ReasoningEffortLevel;
  budgetTokens?: number;
}

export interface ThinkingBehavior {
  enabled?: boolean;
  budgetTokens?: number;
}

export interface ProviderTextResponse {
  text: string;
  thinking: ThinkingSegment[];
}

export type ProviderCallArgs = {
  messages: ProviderMessages;
  maxOutputTokens?: number;
  responseFormat?: ResponseFormat;
  temperature?: number;
  reasoning?: ReasoningBehavior;
  thinking?: ThinkingBehavior;
  signal?: AbortSignal;
  onUpdate?: (update: ProviderTextResponse) => void;
};

/**
 * Fully resolved call context handed to an adapter: the caller's arguments plus the active
 * model, credential, and token ceiling resolved by `providerClient.ts`.
 */
export interface AdapterCallContext extends ProviderCallArgs {
  model: string;
  apiKey?: string;
  /** Token ceiling to use when the caller did not pass `maxOutputTokens`. */
  defaultMaxOutputTokens: number;
}

/**
 * Renders attachments as a short textual note for providers that cannot accept inline media,
 * so the model is at least told that an attachment existed instead of silently losing it.
 *
 * @param attachments - Attachments to describe.
 * @returns A newline-prefixed note, or an empty string when there are no attachments.
 */
export const describeAttachmentsAsText = (attachments?: ProviderAttachment[]): string => {
  if (!attachments || attachments.length === 0) {
    return '';
  }
  const kinds = attachments.map(item => item.mimeType).join(', ');
  return `\n\n[${attachments.length} attachment(s) omitted (${kinds}): the selected provider does not accept inline media.]`;
};
