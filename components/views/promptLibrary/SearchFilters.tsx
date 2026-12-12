/**
 * Prompt Library search filters.
 *
 * Purpose: area / artifact type / runtime / source scope selectors and a path-prefix box,
 * matching the Perfect Prompts search page. Source scope defaults to `project` so external
 * references are opt-in, as before.
 *
 * External dependencies: React; classification vocabularies from the library domain.
 * Fallback semantics: an empty selection means "no filter".
 * Timeout strategy: not applicable.
 */
import React from 'react';
import { AREAS, ARTIFACT_TYPES, RUNTIMES } from '../../../services/promptLibrary/classification';
import type { SearchRequest } from '../../../services/promptLibrary/types';
import { INPUT_CLASS, formatType } from './libraryUi';

export type LibraryFilters = Pick<SearchRequest, 'area' | 'artifactType' | 'runtime' | 'sourceScope' | 'pathPrefix'>;

export const DEFAULT_LIBRARY_FILTERS: LibraryFilters = { sourceScope: 'project' };

interface SearchFiltersProps {
  idPrefix: string;
  filters: LibraryFilters;
  onChange: (filters: LibraryFilters) => void;
}

const FilterSelect: React.FC<{
  id: string;
  label: string;
  value: string | null | undefined;
  options: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string | null) => void;
}> = ({ id, label, value, options, onChange }) => (
  <select
    id={id}
    aria-label={label}
    value={value ?? ''}
    onChange={event => onChange(event.target.value || null)}
    className={INPUT_CLASS}
  >
    <option value="">{label}</option>
    {options.map(option => (
      <option key={option.value} value={option.value}>{option.label}</option>
    ))}
  </select>
);

const toOptions = (values: readonly string[], format: (value: string) => string = value => value) =>
  values.map(value => ({ value, label: format(value) }));

export const SearchFilters: React.FC<SearchFiltersProps> = ({ idPrefix, filters, onChange }) => {
  const update = <K extends keyof LibraryFilters>(key: K, value: LibraryFilters[K]) => onChange({ ...filters, [key]: value });
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
      <FilterSelect id={`${idPrefix}-area`} label="All areas" value={filters.area} options={toOptions(AREAS)} onChange={value => update('area', value)} />
      <FilterSelect
        id={`${idPrefix}-type`}
        label="All types"
        value={filters.artifactType}
        options={toOptions(ARTIFACT_TYPES, formatType)}
        onChange={value => update('artifactType', value)}
      />
      <FilterSelect id={`${idPrefix}-runtime`} label="All runtimes" value={filters.runtime} options={toOptions(RUNTIMES)} onChange={value => update('runtime', value)} />
      <FilterSelect
        id={`${idPrefix}-scope`}
        label="All sources"
        value={filters.sourceScope}
        options={[{ value: 'project', label: 'project' }, { value: 'external_reference', label: 'external reference' }]}
        onChange={value => update('sourceScope', value)}
      />
      <input
        id={`${idPrefix}-path`}
        aria-label="Path prefix"
        placeholder="Optional path prefix"
        value={filters.pathPrefix ?? ''}
        onChange={event => update('pathPrefix', event.target.value || null)}
        className={`${INPUT_CLASS} col-span-2 md:col-span-1`}
      />
    </div>
  );
};
