# Run and deploy your AI Content Suite app

This contains everything you need to run your app locally.

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/aabc8b36-f977-4d8b-80fc-5c3fb35e85b6" />

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/40aa91ca-8b7d-4353-b82d-239b39b867a3" />

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/2a4662bb-f3e3-4ac1-b933-f406ba89d2c9" />

<img width="1049" height="1119" alt="image" src="https://github.com/user-attachments/assets/1f2eee39-a5be-4be1-94a7-82d8beff9265" />

## Run Locally

**Prerequisites:**  Node.js 22.18 or newer (the Prompt Library indexer is a TypeScript script that Node runs directly).


1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev` (this first builds the Prompt Library index; see below)
3. In the app, open **Manage AI Settings** and add API keys for the providers you plan to use. Keys are stored locally in your browser (nothing is baked into the build).

### Free default: Google Gemini

The app defaults to **Google Gemini** with the model alias `gemini-flash-latest`. Google keeps that alias pointed at its newest Flash release, which is the strongest model on the Gemini API free tier, so the app moves to new Flash generations without a code change.

1. Create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Paste it under **Google Gemini** in AI Settings. Refreshing the model list shows every text model your key can use.
3. If you hit free-tier rate limits (HTTP 429), switch to `gemini-flash-lite-latest`, which has higher free quotas.

Note: on the free tier, Google may use prompts and responses to improve its products. Don't send confidential material on a free key.

Other supported providers: OpenAI, OpenRouter, xAI, DeepSeek, Anthropic, and local Ollama. Knowledge-base embeddings default to `gemini-embedding-001` and use the same Gemini key.

## Prompt Library (formerly Perfect Prompts)

The Perfect Prompts library and its Prompt Beacon search now live inside the suite as the **Prompt Library** tool. The desktop Python/Qt app is retired; everything it did is here:

- **Search**: ranked full-text search over prompts, skills, standards, personas, rules and scripts. Bare words match as prefixes ("architect" finds "architecture"). `"quoted phrases"` must appear exactly. You can filter by area, type, runtime, source and path prefix. Ranking is the same BM25 weighting Perfect Prompts used (name and path count most).
- **Batch**: many queries at once, one per line or comma-separated on one line. You get per-query timings and a JSON export.
- **Library**: browse the folder tree, preview any artifact (Markdown renders safely), copy or download it.
- **Hand-off**: **Use in Prompt Enhancer** or **Send to Chat** puts the artifact text into that tool.
- **Query export**: JSON in the original `perfect-prompts.prompt-beacon.query.v1` schema, so existing consumers keep working.

### Where the library comes from

- **Bundled library** (default): the corpus in [`library/`](library/), which holds the former Perfect Prompts content. `npm run dev` and `npm run build` index it into `public/prompt-library/` (git-ignored). Run `npm run library:index` after editing files in `library/`, or `npm run library:index -- --rebuild` to start fresh. Indexing is incremental: files with unchanged size and modification time keep their extracted text.
- **Open Folder…** (Chromium browsers): pick any library folder on disk, such as an existing Perfect Prompts checkout, with read-write access. You can then **add** artifacts (type them in or copy files in) and **remove** files or folders. The index re-syncs after each change. Writes are limited to the library roots (`Prompts`, `Skills`, `Standards`, …), and protected names such as `Application` or `README.md` are never touched.
- **Upload Folder…** (all browsers): index a folder read-only.

Only the library root folders (`Agent_Instructions`, `Guidelines`, `Methodologies`, `Personas`, `Prompts`, `Rules`, `Skills`, `Standards`, `External_References`) are indexed. A `.perfect-promptsignore` file at the library root adds gitignore-style exclusions.

Text is extracted from plain-text and code files, notebooks, PDF text layers, `.docx/.pptx/.xlsx`, OpenDocument files and `.zip`/`.skill` archives (ZIP or tar.gz). Other files are still findable by name and path.
