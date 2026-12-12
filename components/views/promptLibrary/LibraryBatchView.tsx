/**
 * Prompt Library batch view.
 *
 * Purpose: the Perfect Prompts "Batch" page — run many queries at once (one per line, or
 * comma-separated on a single line, quoted phrases preserved), see the top hits per query,
 * preview any hit, and export every query as its own JSON document in one download.
 *
 * External dependencies: the Prompt Library store.
 * Fallback semantics: a failing query shows its error and the rest still run; a malformed
 * batch (unclosed quote) is reported before anything runs.
 * Timeout strategy: none; searches are in-memory.
 */
import React, { useState } from 'react';
import { captureBatch, newBatchExecutionId } from '../../../services/promptLibrary/queryExport';
import type { PromptLibraryStore } from '../../../services/promptLibrary/promptLibraryStore';
import { DEFAULT_BATCH_LIMIT, type BatchQueryResult, type SearchHit } from '../../../services/promptLibrary/types';
import { downloadBlob } from '../../../utils/downloadUtils';
import { ArtifactPreview } from './ArtifactPreview';
import { HitList, INPUT_CLASS, LibraryButton, type LibraryHandoff } from './libraryUi';
import { DEFAULT_LIBRARY_FILTERS, SearchFilters, type LibraryFilters } from './SearchFilters';

interface LibraryBatchViewProps {
  store: PromptLibraryStore;
  ready: boolean;
  sourceLabel: string;
  onHandoff: LibraryHandoff;
}

const PLACEHOLDER = 'One query per line, or comma-separated on one line. Quoted phrases are preserved.\n\n"session handoff"\narchitecture standards\nprompt enhancer';

export const LibraryBatchView: React.FC<LibraryBatchViewProps> = ({ store, ready, sourceLabel, onHandoff }) => {
  const [text, setText] = useState('');
  const [filters, setFilters] = useState<LibraryFilters>(DEFAULT_LIBRARY_FILTERS);
  const [results, setResults] = useState<BatchQueryResult[]>([]);
  const [ranWith, setRanWith] = useState<LibraryFilters>(DEFAULT_LIBRARY_FILTERS);
  const [selected, setSelected] = useState<SearchHit | null>(null);
  const [status, setStatus] = useState('Each query is executed and exported independently.');

  const run = async () => {
    try {
      const batch = await store.batch(text, DEFAULT_BATCH_LIMIT, filters);
      setResults(batch);
      setRanWith(filters);
      setSelected(null);
      const failed = batch.filter(result => result.error).length;
      setStatus(`${batch.length} quer${batch.length === 1 ? 'y' : 'ies'} run${failed ? `, ${failed} failed` : ''}.`);
    } catch (error) {
      setResults([]);
      setStatus(`Batch error: ${(error as Error).message}`);
    }
  };

  const exportAll = () => {
    const exports = captureBatch(sourceLabel, results, DEFAULT_BATCH_LIMIT, ranWith);
    const id = exports[0]?.batch?.batch_execution_id ?? newBatchExecutionId();
    downloadBlob(JSON.stringify(exports, null, 2), 'application/json', `${id}.json`);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <textarea
        aria-label="Batch queries"
        rows={5}
        value={text}
        onChange={event => setText(event.target.value)}
        placeholder={PLACEHOLDER}
        className={INPUT_CLASS}
      />
      <SearchFilters idPrefix="library-batch" filters={filters} onChange={setFilters} />
      <div className="flex items-center gap-2">
        <LibraryButton variant="primary" disabled={!ready || !text.trim()} onClick={run}>Run Batch</LibraryButton>
        <LibraryButton disabled={!results.length} onClick={exportAll}>Export Batch JSON</LibraryButton>
        <span className="text-xs text-text-secondary" role="status">{status}</span>
      </div>
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
          {results.map((result, index) => (
            <section key={`${index}-${result.query}`} aria-label={`Results for ${result.query}`}>
              <h4 className="mb-1 text-xs font-semibold text-text-primary">
                {index + 1}. {result.query}{' '}
                <span className="font-normal text-text-secondary">
                  {result.error ? `— ${result.error}` : `— ${result.hits.length} hit(s), ${result.durationMs.toFixed(1)} ms`}
                </span>
              </h4>
              <HitList hits={result.hits.slice(0, 10)} selectedPath={selected?.path ?? null} onSelect={setSelected} />
            </section>
          ))}
        </div>
        <ArtifactPreview store={store} node={selected} writable={false} onHandoff={onHandoff} />
      </div>
    </div>
  );
};
