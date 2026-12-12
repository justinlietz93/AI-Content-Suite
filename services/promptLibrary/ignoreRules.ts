/**
 * Library ignore rules.
 *
 * Purpose: decide which paths under a library root are part of the corpus. Ported from
 * Perfect Prompts `infrastructure/search/ignore.py`: default tool/cache directories are
 * always skipped, only the designated library root directories are admitted at the top
 * level, and an optional `.perfect-promptsignore` file adds gitignore-style rules
 * (`#` comments, `!` negation, trailing `/` for directories, leading `/` to anchor).
 *
 * External dependencies: none (rules are passed in as text).
 * Fallback semantics: a missing ignore file means "defaults only".
 * Timeout strategy: not applicable; O(rules × path segments) per check.
 */
import { LIBRARY_ROOT_DIRECTORIES } from './classification.ts';

export const IGNORE_FILE_NAME = '.perfect-promptsignore';

export const DEFAULT_IGNORED_DIRECTORIES: ReadonlySet<string> = new Set([
  '.git', '.perfect-prompts', '.venv', 'venv', '__pycache__', '.pytest_cache',
  '.mypy_cache', '.ruff_cache', 'node_modules', 'build', 'dist',
]);

interface IgnoreRule {
  pattern: string;
  negate: boolean;
}

const globToRegExp = (glob: string): RegExp => {
  let source = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === '*') source += '.*';
    else if (char === '?') source += '.';
    else if (char === '[') {
      const close = glob.indexOf(']', index + 1);
      if (close < 0) source += '\\[';
      else {
        const body = glob.slice(index + 1, close).replace(/^!/, '^').replace(/\\/g, '\\\\');
        source += `[${body}]`;
        index = close;
      }
    } else source += char.replace(/[.+^${}()|\\/]/g, '\\$&');
  }
  return new RegExp(`^${source}$`, 's');
};

/** Case-sensitive fnmatch equivalent (`*` also matches `/`, as in Python's fnmatch). */
export const fnmatch = (name: string, pattern: string): boolean => globToRegExp(pattern).test(name);

/**
 * Parses ignore-file text.
 *
 * @param text - Contents of `.perfect-promptsignore` (or `''`).
 * @returns Rules in file order; later rules win.
 */
export const parseIgnoreRules = (text: string): IgnoreRule[] =>
  text.split(/\r?\n/).flatMap(raw => {
    let line = raw.trim();
    if (!line || line.startsWith('#')) return [];
    const negate = line.startsWith('!');
    if (negate) line = line.slice(1).trim();
    return line ? [{ pattern: line.replace(/\\/g, '/'), negate }] : [];
  });

const ruleMatches = (relative: string, isDirectory: boolean, rawPattern: string): boolean => {
  const directoryOnly = rawPattern.endsWith('/');
  let pattern = rawPattern.replace(/\/+$/, '');
  const anchored = pattern.startsWith('/');
  pattern = pattern.replace(/^\/+/, '');
  if (directoryOnly && !isDirectory) return false;
  if (anchored) return fnmatch(relative, pattern) || relative.startsWith(`${pattern}/`);
  if (pattern.includes('/')) return fnmatch(relative, pattern) || relative.startsWith(`${pattern.replace(/\*+$/, '')}/`);
  return relative.split('/').some(part => fnmatch(part, pattern));
};

export class IgnoreMatcher {
  private readonly rules: IgnoreRule[];

  /**
   * @param ignoreFileText - Contents of the root's `.perfect-promptsignore`, if any.
   */
  constructor(ignoreFileText = '') {
    this.rules = parseIgnoreRules(ignoreFileText);
  }

  /**
   * Decides whether a node is excluded from the corpus.
   *
   * @param relativePath - POSIX path relative to the library root.
   * @param isDirectory - Whether the node is a directory.
   * @returns True when the node (and, for directories, everything below it) is skipped.
   */
  ignored(relativePath: string, isDirectory: boolean): boolean {
    const parts = relativePath.split('/');
    const name = parts[parts.length - 1];
    if (isDirectory && DEFAULT_IGNORED_DIRECTORIES.has(name)) return true;
    if (parts.length === 1 && !LIBRARY_ROOT_DIRECTORIES.has(name)) return true;
    let ignored = false;
    for (const rule of this.rules) {
      if (ruleMatches(relativePath, isDirectory, rule.pattern)) ignored = !rule.negate;
    }
    return ignored;
  }
}
