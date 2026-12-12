/**
 * Prompt Library search view.
 *
 * Purpose: the Perfect Prompts "Search" page inside the suite — query box with quoted-phrase
 * support, filters, ranked results with highlighted snippets, an artifact preview, and
 * "Export Query JSON" (schema `perfect-prompts.prompt-beacon.query.v1`).
 *
 * External dependencies: the Prompt Library store (search runs in its worker).
 * Fallback semantics: query syntax errors and engine failures are shown inline; the
 * previous results are cleared so stale hits are never presented as current.
 * Timeout strategy: none; searches are in-memory.
 */
import React, { useState } from 'react';
import { captureQuery, exportFileName } from '../../../services/promptLibrary/queryExport';
import type { PromptLibraryStore } from '../../../services/promptLibrary/promptLibraryStore';
import { DEFAULT_SEARCH_LIMIT, type SearchHit } from '../../../services/promptLibrary/types';
import { downloadBlob } from '../../../utils/downloadUtils';
import { ArtifactPreview } from './ArtifactPreview';
import { HitList, INPUT_CLASS, LibraryButton, type LibraryHandoff } from './libraryUi';
import { DEFAULT_LIBRARY_FILTERS, SearchFilters, type LibraryFilters } from './SearchFilters';

interface LibrarySearchViewProps {
  store: PromptLibraryStore;
  ready: boolean;
  writable: boolean;
  sourceLabel: string;
  onHandoff: LibraryHandoff;
  onRemove: (path: string, isDirectory: boolean) => void;
}

export const LibrarySearchView: React.FC<LibrarySearchViewProps> = ({ store, ready, writable, sourceLabel, onHandoff, onRemove }) => {
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<LibraryFilters>(DEFAULT_LIBRARY_FILTERS);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [selected, setSelected] = useState<SearchHit | null>(null);
  const [summary, setSummary] = useState('Project-authored material is searched by default; external references are available from the source filter.');
  const [lastRun, setLastRun] = useState<{ query: string; filters: LibraryFilters; durationMs: number } | null>(null);

  const runSearch = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!query.trim()) return;
    try {
      const response = await store.search({ ...filters, query, limit: DEFAULT_SEARCH_LIMIT });
      setHits(response.hits);
      setSelected(response.hits[0] ?? null);
      setLastRun({ query, filters, durationMs: response.durationMs });
      setSummary(`${response.hits.length} result(s) in ${response.durationMs.toFixed(1)} ms`);
    } catch (error) {
      setHits([]);
      setSelected(null);
      setLastRun(null);
      setSummary(`Search error: ${(error as Error).message}`);
    }
  };

  const exportQuery = () => {
    if (!lastRun) return;
    const captured = captureQuery(sourceLabel, { ...lastRun.filters, query: lastRun.query, limit: DEFAULT_SEARCH_LIMIT }, hits, lastRun.durationMs);
    downloadBlob(JSON.stringify(captured, null, 2), 'application/json', exportFileName());
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <form className="flex gap-2" onSubmit={runSearch}>
        <input
          aria-label="Search the library"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder='Search prompts, skills, standards, personas, scripts…  e.g. "session handoff" or architecture'
          className={INPUT_CLASS}
        />
        <LibraryButton type="submit" variant="primary" disabled={!ready || !query.trim()}>Search</LibraryButton>
        <LibraryButton onClick={exportQuery} disabled={!lastRun}>Export Query JSON</LibraryButton>
      </form>
      <SearchFilters idPrefix="library-search" filters={filters} onChange={setFilters} />
      <p className="text-xs text-text-secondary" role="status">{summary}</p>
      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-h-0 overflow-y-auto pr-1">
          <HitList hits={hits} selectedPath={selected?.path ?? null} onSelect={setSelected} />
        </div>
        <ArtifactPreview store={store} node={selected} writable={writable} onHandoff={onHandoff} onRemove={onRemove} />
      </div>
    </div>
  );
};
