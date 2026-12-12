# Prompt Library corpus

This folder is the content of the **Prompt Library** tool in AI Content Suite. It was formerly the Perfect Prompts repository (v2.0.4); the Perfect Prompts desktop app was replaced by the suite's Prompt Library tool.

The filesystem is the library: add, edit or remove files here, then run `npm run library:index`. `npm run dev` and `npm run build` also index it. The app's search index is a disposable projection written to `public/prompt-library/`.

Indexed roots: `Agent_Instructions`, `Guidelines`, `Methodologies`, `Personas`, `Prompts`, `Rules`, `Skills`, `Standards`, and `External_References` if you add one. Files at this top level, including this README, are not indexed.

Licensed under the MIT License (see `LICENSE`).
