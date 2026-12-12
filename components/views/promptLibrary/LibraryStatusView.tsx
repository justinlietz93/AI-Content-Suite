/**
 * Prompt Library index status view.
 *
 * Purpose: show what the active index contains — source, build time, node/file counts,
 * extraction errors and per-area / per-type breakdowns (the desktop app's status panel).
 *
 * External dependencies: React only.
 * Fallback semantics: renders a hint when no index is loaded.
 * Timeout strategy: not applicable.
 */
import React from 'react';
import type { IndexStatus } from '../../../services/promptLibrary/types';
import { formatType } from './libraryUi';

const CountTable: React.FC<{ title: string; counts: Record<string, number>; format?: (key: string) => string }> = ({
  title,
  counts,
  format = key => key,
}) => (
  <div>
    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">{title}</h4>
    <table className="w-full text-sm">
      <tbody>
        {Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => (
          <tr key={key} className="border-b border-border-color/50">
            <td className="py-1 text-text-primary">{format(key)}</td>
            <td className="py-1 text-right tabular-nums text-text-secondary">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const LibraryStatusView: React.FC<{ status: IndexStatus | null }> = ({ status }) => {
  if (!status) return <p className="text-sm text-text-secondary">No index loaded yet.</p>;
  const facts: Array<[string, string]> = [
    ['Source', status.sourceLabel],
    ['Index built', status.builtAt ? new Date(status.builtAt).toLocaleString() : '—'],
    ['Nodes', String(status.nodeCount)],
    ['Files with text', String(status.indexedFileCount)],
    ['Files indexed by name only', String(status.skippedFileCount)],
    ['Extraction errors', String(status.errorCount)],
  ];
  return (
    <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto md:grid-cols-3">
      <dl className="space-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-text-secondary">{label}</dt>
            <dd className="text-text-primary">{value}</dd>
          </div>
        ))}
      </dl>
      <CountTable title="By area" counts={status.areaCounts} />
      <CountTable title="By type" counts={status.typeCounts} format={formatType} />
    </div>
  );
};
