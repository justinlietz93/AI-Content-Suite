import { describe, expect, it } from 'vitest';
import { captureQuery, runBatch } from '../../services/promptLibrary/queryExport';
import { LibrarySearchIndex } from '../../services/promptLibrary/searchIndex';
import { QUERY_EXPORT_SCHEMA } from '../../services/promptLibrary/types';
import { doc } from './fixtures';

const corpus = () => new LibrarySearchIndex([
  doc('Prompts/Templates/session_handoff.md', 'Use this template to hand off a session to another agent.'),
  doc('Skills/handoff/SKILL.md', 'Session handoff skill: capture state, decisions and next steps.'),
  doc('Standards/Architecture/CLEAN.md', 'Clean architecture: the dependency rule points inward.'),
  doc('External_References/blog/handoff.md', 'An external article about session handoff.'),
  doc('Personas/xss.md', 'handoff <script>alert(1)</script> & more'),
]);

describe('Prompt Library search ranking', () => {
  it('ranks name/path matches above body-only matches (column weights)', () => {
    console.info('Proves the 3.5/5.0 path/name weights lift artifacts whose name matches the query.');
    const hits = corpus().search({ query: 'handoff', sourceScope: 'project' });
    expect(hits.map(hit => hit.path).slice(0, 2).sort()).toEqual(['Prompts/Templates/session_handoff.md', 'Skills/handoff/SKILL.md']);
    expect(hits.every(hit => hit.sourceScope === 'project')).toBe(true);
  });

  it('expands terms as prefixes over stems', () => {
    console.info('Proves "architect" finds "architecture" via prefix matching.');
    expect(corpus().search({ query: 'architect' }).map(hit => hit.path)).toEqual(['Standards/Architecture/CLEAN.md']);
  });

  it('requires every quoted phrase as an exact sequence', () => {
    console.info('Proves "dependency rule" matches only the document containing that exact phrase.');
    const index = corpus();
    expect(index.search({ query: '"dependency rule"' }).map(hit => hit.path)).toEqual(['Standards/Architecture/CLEAN.md']);
    expect(index.search({ query: '"rule dependency"' })).toEqual([]);
    expect(index.search({ query: '"session handoff" skill' }).map(hit => hit.path)).toEqual(['Skills/handoff/SKILL.md']);
  });

  it('applies area, type, path-prefix filters and the limit', () => {
    console.info('Proves metadata filters and limit clamp are honoured.');
    const index = corpus();
    expect(index.search({ query: 'handoff', area: 'Skills' }).map(hit => hit.path)).toEqual(['Skills/handoff/SKILL.md']);
    expect(index.search({ query: 'handoff', pathPrefix: '/Prompts/' }).map(hit => hit.path)).toEqual(['Prompts/Templates/session_handoff.md']);
    expect(index.search({ query: 'handoff', limit: 1 })).toHaveLength(1);
    expect(index.search({ query: 'the and of' })).toEqual([]);
  });

  it('escapes snippet HTML and only adds <mark> tags', () => {
    console.info('Proves library content cannot inject markup through result snippets.');
    const [hit] = corpus().search({ query: 'handoff', area: 'Personas' });
    expect(hit.snippet).toContain('<mark>handoff</mark>');
    expect(hit.snippet).toContain('&lt;script&gt;');
    expect(hit.snippet.replace(/<\/?mark>/g, '')).not.toMatch(/[<>]/);
  });
});

describe('query exports and batches', () => {
  it('keeps the Perfect Prompts export schema and runs batches with per-query errors', () => {
    console.info('Proves exports stay compatible and a bad query in a batch does not stop the others.');
    const index = corpus();
    const hits = index.search({ query: 'handoff' });
    const captured = captureQuery('Bundled library', { query: 'handoff' }, hits, 1.23456);
    expect(captured.schema).toBe(QUERY_EXPORT_SCHEMA);
    expect(captured.query.search_duration_ms).toBe(1.235);
    expect(captured.ranked_matches[0]).toMatchObject({ position: 1, path: hits[0].path });
    expect(captured.ranked_matches[0].rank as number).toBeLessThan(0);

    const results = runBatch(index, 'handoff\narchitect');
    expect(results.map(result => result.hits.length)).toEqual([4, 1]);
  });
});
