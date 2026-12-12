# TODO Checklist

## Goal: Merge Perfect Prompts into AI Content Suite as the Prompt Library tool

### Phase 1: Corpus
- [x] Copy the Perfect Prompts library roots into `library/` (with LICENSE and map)
- [x] Exclude `library/` from tsc and vitest

### Phase 2: Prompt Beacon port (`services/promptLibrary/`)
- [x] Path classification (areas, types, runtimes, scopes)
- [x] Query language: terms, quoted phrases, stop words, batch splitting
- [x] FTS5-equivalent tokenizer (unicode61 + Porter) and BM25F ranking with original column weights
- [x] Safe snippets (escaped text plus `<mark>`)
- [x] Ignore rules (`.perfect-promptsignore`), extraction (text, notebook, PDF, OOXML, ODF, ZIP, tar.gz)
- [x] Incremental corpus builder; build-time index script (`npm run library:index`)
- [x] Query export schema v1 and batch runner
- [x] Web Worker engine with in-process fallback; app-wide store

### Phase 3: UI and integration
- [x] Search, Batch, Library (tree, preview, add/remove), Index Status views
- [x] Bundled, read-write folder (File System Access) and read-only upload sources
- [x] Hand-off to Prompt Enhancer and Chat; sidebar entry
- [x] Unit, store and component tests; verified in Chromium against the full corpus

### Follow-ups
- [ ] Split `components/views/viewers/ScaffoldGraphView.tsx` (551 lines) under 500
- [ ] Split `tests/useChatSubmission.test.ts` (553 lines)
- [ ] Code-split the 1.4 MB main bundle
- [ ] Optional: persist the chosen library folder handle in IndexedDB
