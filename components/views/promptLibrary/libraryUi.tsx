/**
 * Shared Prompt Library UI primitives.
 *
 * Purpose: small presentational pieces reused across the Search, Batch, Library and Status
 * views (buttons, labels, the hit list and the `handoff` callback contract) so styling stays
 * consistent with the rest of the suite.
 *
 * External dependencies: React only.
 * Fallback semantics: not applicable (presentational).
 * Timeout strategy: not applicable.
 */
import React from 'react';
import type { SearchHit } from '../../../services/promptLibrary/types';

/** Where library content can be sent inside the suite. */
export type LibraryHandoffTarget = 'promptEnhancer' | 'chat';

/** Callback that hands artifact text to another tool. */
export type LibraryHandoff = (target: LibraryHandoffTarget, text: string) => void;

export const INPUT_CLASS =
  'w-full px-3 py-2 bg-input border border-border-color rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-ring text-text-primary placeholder-text-secondary text-sm';

type ButtonVariant = 'primary' | 'secondary' | 'danger';

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
  secondary: 'bg-secondary text-text-primary hover:bg-secondary/80 border border-border-color',
  danger: 'bg-red-600/80 text-white hover:bg-red-600',
};

/** Compact action button. */
export const LibraryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }> = ({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...props
}) => (
  <button
    type={type}
    className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASS[variant]} ${className}`}
    {...props}
  />
);

/** Small uppercase field label. */
export const FieldLabel: React.FC<{ htmlFor?: string; children: React.ReactNode }> = ({ htmlFor, children }) => (
  <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-text-secondary">
    {children}
  </label>
);

/** Human-readable artifact type (`agent_prompt` → `agent prompt`). */
export const formatType = (type: string): string => type.replace(/_/g, ' ');

interface HitListProps {
  hits: SearchHit[];
  selectedPath: string | null;
  onSelect: (hit: SearchHit) => void;
}

/**
 * Ranked hit list. Snippets come from the engine already HTML-escaped with only `<mark>`
 * tags added (see `services/promptLibrary/snippet.ts`), so they are safe to inject.
 */
export const HitList: React.FC<HitListProps> = ({ hits, selectedPath, onSelect }) => (
  <ul className="flex flex-col gap-2" role="listbox" aria-label="Search results">
    {hits.map(hit => (
      <li key={hit.path}>
        <button
          type="button"
          role="option"
          aria-selected={hit.path === selectedPath}
          onClick={() => onSelect(hit)}
          className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
            hit.path === selectedPath ? 'border-primary bg-primary/10' : 'border-border-color bg-secondary/40 hover:bg-secondary/70'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-text-primary">{hit.name}</span>
            <span className="shrink-0 text-[10px] uppercase tracking-wide text-text-secondary">
              {formatType(hit.artifactType)}{hit.runtime ? ` · ${hit.runtime}` : ''}
            </span>
          </div>
          <div className="truncate text-[11px] text-text-secondary">{hit.path}</div>
          <div
            className="mt-1 line-clamp-2 text-xs text-text-secondary [&_mark]:rounded [&_mark]:bg-primary/30 [&_mark]:px-0.5 [&_mark]:text-text-primary"
            dangerouslySetInnerHTML={{ __html: hit.snippet }}
          />
        </button>
      </li>
    ))}
  </ul>
);
