/**
 * Safety rules for adding and removing library artifacts.
 *
 * Purpose: validate destination folders, file names and removal targets before any write
 * to a user's library folder. Ported from Perfect Prompts `LocalArtifactStore`: paths must
 * be root-relative with no `.`/`..` segments, the root itself can't be removed, protected
 * root names (`.git`, `Application`, `README.md`, …) are never touched, and writes are only
 * allowed under a library root directory (`Prompts`, `Skills`, …).
 *
 * External dependencies: none.
 * Fallback semantics: every violation throws `ArtifactPathError`; nothing is coerced.
 * Timeout strategy: not applicable.
 */
import { LIBRARY_ROOT_DIRECTORIES, normalizeLibraryPath } from './classification.ts';

export const PROTECTED_ROOT_NAMES: ReadonlySet<string> = new Set([
  '.git', '.perfect-prompts', '.venv', 'Application',
  'README.md', 'LICENSE', '.gitmodules', '.gitignore', 'install.py', 'REPOSITORY_MAP.md',
]);

export class ArtifactPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArtifactPathError';
  }
}

/**
 * Splits and validates a root-relative path.
 *
 * @param value - Root-relative path (either slash style).
 * @returns Path segments (empty for the root).
 * @throws ArtifactPathError for absolute paths or `.`/`..` segments.
 */
export const safeRelativeSegments = (value: string): string[] => {
  const raw = value.trim().replace(/\\/g, '/');
  // Leading/trailing slashes are stripped (as Perfect Prompts did); drive-qualified paths are absolute.
  if (/^[a-zA-Z]:/.test(raw)) {
    throw new ArtifactPathError('Path must be library-relative, not absolute.');
  }
  const normalized = normalizeLibraryPath(raw);
  if (!normalized) return [];
  const segments = normalized.split('/');
  if (segments.some(segment => segment === '.' || segment === '..' || segment === '')) {
    throw new ArtifactPathError('Path must not contain "." or ".." segments.');
  }
  return segments;
};

/**
 * Validates a single file or folder name.
 *
 * @param name - Proposed name.
 * @returns The trimmed name.
 * @throws ArtifactPathError when the name is empty, contains a slash, or is `.`/`..`.
 */
export const validateArtifactName = (name: string): string => {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[\\/]/.test(trimmed)) {
    throw new ArtifactPathError('Target name must be one file or folder name.');
  }
  return trimmed;
};

const requireNotProtected = (segments: string[]) => {
  if (segments.length && PROTECTED_ROOT_NAMES.has(segments[0])) {
    throw new ArtifactPathError(`Protected library path: ${segments[0]}`);
  }
};

/**
 * Validates a destination directory for an add.
 *
 * @param directory - Root-relative destination folder.
 * @returns Validated segments; the first is always a library root directory.
 * @throws ArtifactPathError when outside the library roots or protected.
 */
export const validateAddDestination = (directory: string): string[] => {
  const segments = safeRelativeSegments(directory);
  requireNotProtected(segments);
  if (!segments.length || !LIBRARY_ROOT_DIRECTORIES.has(segments[0])) {
    throw new ArtifactPathError(`Add artifacts inside a library folder (${Array.from(LIBRARY_ROOT_DIRECTORIES).join(', ')}).`);
  }
  return segments;
};

/**
 * Validates a removal target.
 *
 * @param relativePath - Root-relative path of the artifact to remove.
 * @returns Validated, non-empty segments.
 * @throws ArtifactPathError for the root itself or protected paths.
 */
export const validateRemoveTarget = (relativePath: string): string[] => {
  const segments = safeRelativeSegments(relativePath);
  if (!segments.length) throw new ArtifactPathError('The library root cannot be removed.');
  requireNotProtected(segments);
  return segments;
};
