/**
 * Prompt Beacon query language.
 *
 * Purpose: parse a free-text library query into broad terms (OR-matched, prefix-expanded)
 * and quoted phrases (all required, matched as exact token sequences), and split batch input
 * into individual queries. Ported from Perfect Prompts `infrastructure/search/query.py` and
 * `application/use_cases/batch_query.py` with the same stop words and limits.
 *
 * External dependencies: none.
 * Fallback semantics: an unbalanced double quote raises `QuerySyntaxError` so the UI can
 * show the problem instead of silently searching for something else.
 * Timeout strategy: not applicable; parsing is synchronous and linear in query length.
 */

/** Word pattern equivalent to Python's Unicode `\w+`. */
const WORD_PATTERN = /[\p{L}\p{N}\p{M}_]+/gu;
const QUOTED_PHRASE_PATTERN = /"([^"]*)"/g;
const MAX_TERMS = 24;

export const STOP_WORDS: ReadonlySet<string> = new Set([
  'a', 'about', 'all', 'an', 'and', 'are', 'as', 'at', 'be', 'been',
  'but', 'by', 'can', 'did', 'do', 'does', 'file', 'files', 'find',
  'for', 'from', 'had', 'has', 'have', 'how', 'i', 'in', 'into', 'is',
  'it', 'me', 'most', 'of', 'on', 'or', 'our', 'project', 'related',
  'show', 'that', 'the', 'their', 'there', 'these', 'this', 'to', 'was',
  'were', 'what', 'when', 'where', 'which', 'who', 'why', 'with',
]);

/** Raised for malformed queries (currently: an unclosed double quote). */
export class QuerySyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuerySyntaxError';
  }
}

export interface QuotedPhrase {
  raw: string;
  tokens: string[];
}

export interface ParsedSearchQuery {
  raw: string;
  terms: string[];
  quotedPhrases: QuotedPhrase[];
}

export type MatchMode = 'mixed' | 'quoted_phrase' | 'broad_terms' | 'empty';

/**
 * Lower-cased word tokens of a string, using the same word definition as the parser.
 *
 * @param text - Any text.
 * @returns Tokens in order of appearance.
 */
export const normalizedWordTokens = (text: string): string[] =>
  Array.from(text.toLowerCase().matchAll(WORD_PATTERN), match => match[0]);

/**
 * Extracts de-duplicated broad terms: at least two characters, not a stop word, max 24.
 *
 * @param query - Unquoted query text.
 * @returns Terms in first-seen order.
 */
export const queryTerms = (query: string): string[] => {
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const term of normalizedWordTokens(query)) {
    if (term.length < 2 || STOP_WORDS.has(term) || seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
    if (terms.length === MAX_TERMS) break;
  }
  return terms;
};

/**
 * Parses a query into broad terms and quoted phrases.
 *
 * @param query - Raw query, e.g. `agent "system prompt" review`.
 * @returns The parsed query; `terms` and `quotedPhrases` may both be empty.
 * @throws QuerySyntaxError when the query contains an odd number of double quotes.
 */
export const parseSearchQuery = (query: string): ParsedSearchQuery => {
  if ((query.match(/"/g)?.length ?? 0) % 2 === 1) {
    throw new QuerySyntaxError('A quoted phrase is missing its closing double quote.');
  }
  const quotedPhrases: QuotedPhrase[] = [];
  const seenPhrases = new Set<string>();
  const unquoted: string[] = [];
  let cursor = 0;
  for (const match of query.matchAll(QUOTED_PHRASE_PATTERN)) {
    const start = match.index ?? 0;
    unquoted.push(query.slice(cursor, start));
    const tokens = normalizedWordTokens(match[1]);
    const key = tokens.join(' ');
    if (tokens.length && !seenPhrases.has(key)) {
      seenPhrases.add(key);
      quotedPhrases.push({ raw: match[1], tokens });
    }
    cursor = start + match[0].length;
  }
  unquoted.push(query.slice(cursor));
  return { raw: query, terms: queryTerms(unquoted.join(' ')), quotedPhrases };
};

/**
 * Describes how a parsed query will match.
 *
 * @param parsed - Output of `parseSearchQuery`.
 * @returns `mixed`, `quoted_phrase`, `broad_terms` or `empty`.
 */
export const matchModeOf = (parsed: ParsedSearchQuery): MatchMode => {
  if (parsed.quotedPhrases.length && parsed.terms.length) return 'mixed';
  if (parsed.quotedPhrases.length) return 'quoted_phrase';
  if (parsed.terms.length) return 'broad_terms';
  return 'empty';
};

const WORD_CHAR = '[\\p{L}\\p{N}\\p{M}_]';
const NON_WORD = '[^\\p{L}\\p{N}\\p{M}_]+';
const sequencePatterns = new Map<string, RegExp>();

/**
 * Regex equivalent of "the field's word tokens contain `phrase` contiguously": tokens are
 * whole words separated by one or more non-word characters. Matching with a cached regex
 * avoids tokenizing whole documents for every candidate.
 */
const sequencePattern = (phrase: string[]): RegExp => {
  const key = phrase.join(' ');
  let pattern = sequencePatterns.get(key);
  if (!pattern) {
    const body = phrase.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(NON_WORD);
    pattern = new RegExp(`(?<!${WORD_CHAR})${body}(?!${WORD_CHAR})`, 'iu');
    if (sequencePatterns.size > 256) sequencePatterns.clear();
    sequencePatterns.set(key, pattern);
  }
  return pattern;
};

const containsTokenSequence = (text: string, phrase: string[]): boolean =>
  !phrase.length || sequencePattern(phrase).test(text);

/**
 * Checks that every quoted phrase occurs, as an exact token sequence, in at least one field.
 *
 * @param phrases - Phrases from the parsed query.
 * @param fields - Searchable fields (path, name, body); `null`/`undefined` count as empty.
 * @returns True when all phrases are present.
 */
export const fieldsMatchAllPhrases = (
  phrases: QuotedPhrase[],
  ...fields: Array<string | null | undefined>
): boolean => phrases.every(phrase => fields.some(field => containsTokenSequence(field ?? '', phrase.tokens)));

/**
 * Splits batch input into queries. Newlines separate queries; when the input is a single
 * line, commas separate them instead. Separators inside double quotes are kept.
 *
 * @param text - Batch input.
 * @returns Non-empty, trimmed queries.
 * @throws QuerySyntaxError when a double quote is left open.
 */
export const splitBatchQueries = (text: string): string[] => {
  const queries: string[] = [];
  let current = '';
  let insideQuotes = false;
  const commaSeparated = !/[\r\n]/.test(text);
  const finish = () => {
    const query = current.trim();
    current = '';
    if (query) queries.push(query);
  };
  for (const character of text) {
    if (character === '"') {
      insideQuotes = !insideQuotes;
      current += character;
    } else if ((character === '\n' || character === '\r' || (character === ',' && commaSeparated)) && !insideQuotes) {
      finish();
    } else {
      current += character;
    }
  }
  if (insideQuotes) throw new QuerySyntaxError('A quoted phrase is missing its closing double quote.');
  finish();
  return queries;
};
