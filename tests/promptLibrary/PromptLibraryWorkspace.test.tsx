import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PromptLibraryWorkspace } from '../../components/views/promptLibrary/PromptLibraryWorkspace';
import { createLibraryEngineCore } from '../../services/promptLibrary/libraryEngineCore';
import { PromptLibraryStore } from '../../services/promptLibrary/promptLibraryStore';
import { CATALOG_SCHEMA, CORPUS_SCHEMA } from '../../services/promptLibrary/types';
import { doc } from './fixtures';

const makeStore = () => {
  const docs = [doc('Prompts/Templates/handoff.md', 'Session handoff template body'), doc('Skills/x/SKILL.md', 'unrelated')];
  const fetchMock = async (url: RequestInfo | URL) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).endsWith('catalog.json')
      ? { schema: CATALOG_SCHEMA, builtAt: '2026-01-01T00:00:00Z', report: { errors: 0 }, nodes: docs.map(({ body: _b, ...node }) => node) }
      : { schema: CORPUS_SCHEMA, builtAt: '2026-01-01T00:00:00Z', bodies: Object.fromEntries(docs.map(item => [item.path, item.body])) }),
  }) as Response;
  return new PromptLibraryStore(createLibraryEngineCore(fetchMock as typeof fetch));
};

afterEach(cleanup);

describe('PromptLibraryWorkspace', () => {
  it('loads the bundled library, searches, previews and hands content to the Prompt Enhancer', async () => {
    console.info('Proves the end-to-end UI flow: auto-load, search, select, preview text, hand-off.');
    const onHandoff = vi.fn();
    render(<PromptLibraryWorkspace store={makeStore()} onHandoff={onHandoff} />);
    await screen.findByText(/2 items/);

    fireEvent.change(screen.getByLabelText('Search the library'), { target: { value: 'handoff' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText(/1 result\(s\)/);
    expect(screen.getByRole('option', { name: /handoff\.md/ })).toHaveAttribute('aria-selected', 'true');

    const useButton = screen.getByRole('button', { name: 'Use in Prompt Enhancer' });
    await waitFor(() => expect(useButton).not.toBeDisabled());
    fireEvent.click(useButton);
    expect(onHandoff).toHaveBeenCalledWith('promptEnhancer', 'Session handoff template body');
  });

  it('shows query syntax errors inline', async () => {
    console.info('Proves an unclosed quote is reported to the user rather than silently ignored.');
    render(<PromptLibraryWorkspace store={makeStore()} onHandoff={vi.fn()} />);
    await screen.findByText(/2 items/);
    fireEvent.change(screen.getByLabelText('Search the library'), { target: { value: '"open' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/Search error: A quoted phrase is missing/)).toBeInTheDocument();
  });

  it('browses the folder tree and hides write actions for read-only sources', async () => {
    console.info('Proves the Library tab renders the tree and read-only sources expose no add/remove.');
    render(<PromptLibraryWorkspace store={makeStore()} onHandoff={vi.fn()} />);
    await screen.findByText(/2 items/);
    fireEvent.click(screen.getByRole('tab', { name: 'Library' }));
    expect(screen.getByText(/Read-only source/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});
