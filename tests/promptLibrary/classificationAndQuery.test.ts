import { describe, expect, it } from 'vitest';
import { classifyRelativePath, isLibraryRelativePath } from '../../services/promptLibrary/classification';
import { porterStem } from '../../services/promptLibrary/porterStemmer';
import {
  QuerySyntaxError,
  fieldsMatchAllPhrases,
  matchModeOf,
  parseSearchQuery,
  splitBatchQueries,
} from '../../services/promptLibrary/queryParser';
import { tokenize } from '../../services/promptLibrary/textTokenizer';

describe('library classification (ported from Perfect Prompts)', () => {
  it('derives area, type and runtime from the path alone', () => {
    console.info('Proves the TypeScript classifier assigns the same vocabulary the Python app used.');
    expect(classifyRelativePath('Prompts/Templates/handoff.md')).toEqual({
      area: 'Prompt Templates', artifactType: 'prompt_template', runtime: 'plaintext', sourceScope: 'project',
    });
    expect(classifyRelativePath('Prompts/Runtime_Bindings/Python/agent_prompts/x.py')).toMatchObject({
      area: 'Prompt Implementations', artifactType: 'agent_prompt', runtime: 'python',
    });
    expect(classifyRelativePath('Prompts/Context_Builder_Prompts/a.txt')).toMatchObject({ area: 'Context Builders', artifactType: 'context_builder' });
    expect(classifyRelativePath('Methodologies/x/AGENTS.md').artifactType).toBe('agent_instruction');
    expect(classifyRelativePath('External_References/lib/a.go')).toMatchObject({ sourceScope: 'external_reference', runtime: 'go' });
    expect(classifyRelativePath('README.md')).toMatchObject({ area: 'Repository', artifactType: 'repository_metadata' });
    expect(classifyRelativePath('Random/thing.bin')).toMatchObject({ area: 'Other', runtime: '' });
    expect(isLibraryRelativePath('Skills/a/SKILL.md')).toBe(true);
    expect(isLibraryRelativePath('Application/main.py')).toBe(false);
  });
});

describe('query language', () => {
  it('drops stop words and short terms, keeps quoted phrases', () => {
    console.info('Proves query parsing matches Prompt Beacon: stop words removed, phrases kept intact.');
    const parsed = parseSearchQuery('find the "Session Handoff" prompts for a project x');
    expect(parsed.terms).toEqual(['prompts']);
    expect(parsed.quotedPhrases).toEqual([{ raw: 'Session Handoff', tokens: ['session', 'handoff'] }]);
    expect(matchModeOf(parsed)).toBe('mixed');
    expect(matchModeOf(parseSearchQuery('the of'))).toBe('empty');
  });

  it('rejects an unclosed quote instead of guessing', () => {
    console.info('Proves malformed queries fail loudly with QuerySyntaxError.');
    expect(() => parseSearchQuery('"open phrase')).toThrow(QuerySyntaxError);
    expect(() => splitBatchQueries('a\n"b')).toThrow(QuerySyntaxError);
  });

  it('splits batches on newlines, or on commas for single-line input, never inside quotes', () => {
    console.info('Proves batch splitting preserves quoted commas and switches separator by line count.');
    expect(splitBatchQueries('alpha, "beta, gamma", delta')).toEqual(['alpha', '"beta, gamma"', 'delta']);
    expect(splitBatchQueries('one, two\n\nthree')).toEqual(['one, two', 'three']);
  });

  it('matches phrases only as contiguous whole-word sequences', () => {
    console.info('Proves phrase verification requires adjacency and whole words, case-insensitively.');
    const [phrase] = parseSearchQuery('"system prompt"').quotedPhrases;
    expect(fieldsMatchAllPhrases([phrase], 'A System-Prompt guide')).toBe(true);
    expect(fieldsMatchAllPhrases([phrase], 'system design prompt')).toBe(false);
    expect(fieldsMatchAllPhrases([phrase], 'ecosystem prompts')).toBe(false);
  });
});

describe('tokenizer and stemmer (FTS5 porter unicode61 equivalent)', () => {
  it('stems English inflections to a shared root and folds diacritics', () => {
    console.info('Proves prompts/prompting/prompted index identically and café matches cafe.');
    expect(['prompts', 'prompting', 'prompted'].map(porterStem)).toEqual(['prompt', 'prompt', 'prompt']);
    expect(porterStem('relational')).toBe('relat');
    expect(porterStem('generalization')).toBe('gener');
    expect(porterStem('caresses')).toBe('caress');
    expect(tokenize('Café_Menu-items')).toEqual(['cafe', 'menu', 'item']);
  });
});
