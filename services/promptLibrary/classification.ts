/**
 * Path-derived classification for the Prompt Library corpus.
 *
 * Purpose: assign every library path an area, artifact type, runtime and source scope using
 * only its location and extension. Ported from Perfect Prompts `domain/classification.py`;
 * the vocabulary is unchanged so filters and exported queries stay compatible.
 *
 * External dependencies: none (pure functions, safe in Node, browser and worker contexts).
 * Fallback semantics: unknown locations classify as `Other`/`other`; top-level files as
 * `Repository`/`repository_metadata`; unknown extensions get an empty runtime.
 * Timeout strategy: not applicable; no I/O happens here.
 */
import type { ArtifactClassification } from './types.ts';

export const AREAS = [
  'Agent Instructions',
  'Methodologies',
  'Personas',
  'Standards',
  'Prompt Templates',
  'Prompt Implementations',
  'Context Builders',
  'Rules',
  'Skills',
  'Guidelines',
  'External References',
  'Repository',
  'Other',
] as const;

export const ARTIFACT_TYPES = [
  'agent_instruction',
  'methodology',
  'persona',
  'standard',
  'prompt_template',
  'ruleset',
  'skill',
  'agent_prompt',
  'summary_prompt',
  'context_builder',
  'education_prompt',
  'prompt',
  'example',
  'reference',
  'repository_metadata',
  'other',
] as const;

export const RUNTIMES = ['plaintext', 'python', 'typescript', 'rust', 'go', 'json', 'structured_text', 'mixed'] as const;

/** Top-level directories that make up the library corpus; anything else at the root is excluded. */
export const LIBRARY_ROOT_DIRECTORIES: ReadonlySet<string> = new Set([
  'Agent_Instructions',
  'Guidelines',
  'Methodologies',
  'Personas',
  'Prompts',
  'Rules',
  'Skills',
  'Standards',
  'External_References',
]);

const RUNTIME_DIRECTORY_NAMES: ReadonlyArray<string> = [
  'python', 'typescript', 'rust', 'go', 'plaintext', 'json', 'structured_text',
];

const RUNTIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.py': 'python',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.rs': 'rust',
  '.go': 'go',
  '.txt': 'plaintext',
  '.json': 'json',
  '.jsonl': 'json',
  '.yaml': 'structured_text',
  '.yml': 'structured_text',
  '.xml': 'structured_text',
  '.md': 'plaintext',
};

/**
 * Normalizes a user- or filesystem-supplied path to the POSIX, root-relative form used as
 * the index key (backslashes become slashes; leading/trailing slashes are removed).
 *
 * @param relativePath - Path relative to the library root.
 * @returns The normalized path (may be `''` for the root itself).
 */
export const normalizeLibraryPath = (relativePath: string): string =>
  relativePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');

/**
 * Returns the lower-cased extension of the last path segment, including the dot.
 *
 * @param name - File name or path.
 * @returns Extension such as `.md`, or `''` when the name has none.
 */
export const extensionOf = (name: string): string => {
  const base = name.split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
};

/**
 * Reports whether a root-relative path lives inside one of the library root directories.
 *
 * @param relativePath - Path relative to the library root.
 * @returns True for corpus paths; false for the root itself and repository infrastructure.
 */
export const isLibraryRelativePath = (relativePath: string): boolean => {
  const normalized = normalizeLibraryPath(relativePath);
  if (!normalized || normalized === '.') return false;
  return LIBRARY_ROOT_DIRECTORIES.has(normalized.split('/')[0]);
};

const runtimeOf = (parts: string[]): string => {
  const lowered = new Set(parts.map(part => part.toLowerCase()));
  for (const name of RUNTIME_DIRECTORY_NAMES) {
    if (lowered.has(name)) return name;
  }
  return RUNTIME_BY_EXTENSION[extensionOf(parts[parts.length - 1] ?? '')] ?? '';
};

const promptFamily = (lowered: string[]): [artifactType: string, area: string] => {
  if (lowered.includes('context_builder_prompts')) return ['context_builder', 'Context Builders'];
  if (lowered.includes('agent_prompts')) return ['agent_prompt', 'Prompt Implementations'];
  if (lowered.includes('summary_prompts')) return ['summary_prompt', 'Prompt Implementations'];
  if (lowered.includes('education_prompts')) return ['education_prompt', 'Prompt Implementations'];
  if (lowered.includes('examples')) return ['example', 'Prompt Implementations'];
  return ['prompt', 'Prompt Implementations'];
};

const make = (
  area: string,
  artifactType: string,
  runtime: string,
  sourceScope: ArtifactClassification['sourceScope'] = 'project',
): ArtifactClassification => ({ area, artifactType, runtime, sourceScope });

/**
 * Classifies a root-relative library path.
 *
 * @param relativePath - Path relative to the library root (either slash style).
 * @returns The artifact classification; never throws.
 */
export const classifyRelativePath = (relativePath: string): ArtifactClassification => {
  const normalized = normalizeLibraryPath(relativePath);
  if (!normalized || normalized === '.') return make('Repository', 'repository_metadata', '');
  const parts = normalized.split('/');
  const lowered = parts.map(part => part.toLowerCase());
  const runtime = runtimeOf(parts);
  const name = parts[parts.length - 1].toLowerCase();

  switch (parts[0]) {
    case 'External_References':
      return make('External References', 'reference', runtime, 'external_reference');
    case 'Agent_Instructions':
      return make('Agent Instructions', 'agent_instruction', runtime);
    case 'Methodologies':
      return make('Methodologies', name.endsWith('agents.md') ? 'agent_instruction' : 'methodology', runtime);
    case 'Personas':
      return make('Personas', 'persona', runtime);
    case 'Standards':
      return make('Standards', 'standard', runtime);
    case 'Rules':
      return make('Rules', 'ruleset', runtime);
    case 'Skills':
      return make('Skills', 'skill', runtime);
    case 'Guidelines':
      return make('Guidelines', 'reference', runtime);
    case 'Prompts': {
      if (parts.length > 1 && parts[1] === 'Templates') return make('Prompt Templates', 'prompt_template', runtime);
      const [artifactType, area] = promptFamily(lowered);
      return make(area, artifactType, runtime);
    }
    default:
      return parts.length === 1
        ? make('Repository', 'repository_metadata', runtime)
        : make('Other', 'other', runtime);
  }
};
