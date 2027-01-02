# Ground MVP plan

Ground is a local-first notes app with the feel of Notion: pages, blocks, databases. Like Obsidian, your notes are a folder of plain Markdown files that any editor can open, and the app is extensible with plugins. AI is whatever model you bring, and any agent can read and write through MCP, an HTTP API or the CLI.

## MVP scope

| # | Feature | Done when |
|---|---------|-----------|
| 1 | Editor | Plate.js with slash menu, headings, lists, to-dos, toggles, quotes, callouts, code, tables, images, dividers, `@` mentions of pages and dates, drag to reorder blocks, Markdown shortcuts |
| 2 | Pages tree | Sidebar with nested pages, drag to move, favorites, trash with restore, page icons and covers, templates (new page from template). The tree is the folder: open any folder of Markdown, an Obsidian vault included, and it works as is |
| 3 | Databases | Inline and full-page databases; table, board, list and calendar views; properties title, text, number, select, multi-select, status, date, checkbox, URL and relation; filter and sort per view; every row is a page. Formulas, rollups and people go to the roadmap |
| 4 | Notion import | One click with a Notion integration token (API), or drop Notion's export zip (Markdown and CSV, or HTML). Keeps nesting, databases, property types, relations, mentions and images |
| 5 | Files and export | The workspace is a folder of Markdown files and the source of truth. Edits made in Obsidian, VS Code, Git or a file sync tool show up in Ground live. Export any time, whole workspace or one page, as Markdown, CSV per database, or a zip |
| 6 | Local search | Full text (SQLite FTS5) plus semantic search with local embeddings on llama.cpp, vectors in sqlite-vec, hybrid ranking. Preset models, hot swap, background re-index |
| 7 | AI chat over notes | A model on the device by default (transformers.js in the browser, Gemma 4 on llama.cpp in the desktop app, quantization picked from the computer's memory), or bring your own: OpenAI-compatible, Anthropic, Ollama, llama.cpp. Answers cite the blocks they used; one click jumps to the block |
| 8 | Agents | MCP server (stdio and HTTP), HTTP API, `ground` CLI. Read, write, search pages and query databases |
| 9 | Sync | iroh peer-to-peer sync between two devices, paired with a short code or QR, works offline and merges edits without conflicts |
| 10 | Plugins | Plugin API (`@ground/plugin-api`): commands, slash menu items, custom blocks with their own Markdown syntax, sidebar panels, settings sections, events, workspace read and write, AI and MCP tools. Install from a folder or a GitHub release; CSS snippets and themes. Third-party plugins run sandboxed with declared permissions |

Not in MVP (roadmap): web publishing, comments, multi-user workspaces, mobile apps, managed cloud sync and hosting.

## Architecture

```mermaid
flowchart LR
  subgraph Desktop["Desktop app (Tauri)"]
    UI["Next.js UI (static export)<br/>Plate.js editor"]
  end
  subgraph Core["ground core (Bun, sidecar binary)"]
    API["Hono local API<br/>127.0.0.1 + token"]
    Store["SQLite: Yjs state, index, FTS5, sqlite-vec"]
    Files["Workspace folder<br/>Markdown + CSV + assets"]
    Sync["iroh endpoint<br/>ground/sync/1"]
  end
  Llama["llama-server<br/>embeddings"]
  AI["Your AI provider"]
  Agents["MCP clients, CLI, scripts"]
  Peer["Your other device"]
  Cloud["Later: Ground Cloud<br/>(one more peer, end-to-end encrypted)"]

  UI <--> API
  Agents <--> API
  API --> Store
  Store --> Files
  API <--> Llama
  API <--> AI
  Sync <--> Peer
  Sync -.-> Cloud
```

- **One core, many clients.** `apps/core` is a Bun process that owns the workspace. The desktop app starts it as a sidecar; the CLI and MCP server talk to it, or open the workspace directly when it is not running. One code path for UI, agents and scripts.
- **The folder is the source of truth.** Pages are Markdown files, rows are Markdown notes with properties, attachments are plain files. `.ground/` holds only a cache (Yjs state, search index, vectors) that is rebuilt from the files when missing. Delete the app and the folder is still your notes. The format is specified in `docs/format.md`.
- **Two-way, live.** Core watches the folder. A file changed outside Ground (Obsidian, VS Code, `git pull`, Syncthing) is parsed and merged into the page's Yjs document, so an open editor updates in place. An edit in Ground is written back to its file within 300 ms, atomically (temp file, then rename), and core skips the watch event of its own write.
- **Live state is CRDT.** Edits from the editor, agents, import, plugins, the file watcher and sync all go through Yjs, so they merge without conflicts. External file edits merge as a three-way diff against the last version Ground wrote, so unsaved edits on both sides survive.
- **Extensible.** Built-in features (search, sync, import and export, AI) register through the same plugin registry that third-party plugins use, so the plugin API stays complete and tested.
- **Server side stays ready for cloud.** `apps/server` (Hono, Better Auth, Polar) is the future Ground Cloud: an always-on peer that stores end-to-end encrypted Yjs updates and assets, plus accounts and billing. The sync protocol is the same one devices use with each other, so cloud is a peer, not a rewrite. It is not shipped in the MVP.

## Workspace format

Obsidian-compatible: a Ground workspace is a vault Obsidian can open, and an Obsidian vault opens in Ground without conversion.

```
My Notes/                      any folder; an existing Obsidian vault works as is
  Projects.md                  page; front matter holds id, icon, cover, tags
  Projects/                    child pages of Projects.md live in the folder of the same name
    Launch plan.md
  Reading list.md              database page; schema and views in front matter
  Reading list.base            Obsidian Bases view of the same rows, so it opens as a table in Obsidian
  Reading list/
    Deep Work.md               one row = one note, properties in front matter
  attachments/
    cover.png                  readable file names; duplicates found by hash in the index
  .ground/
    ground.db                  cache: Yjs state, index, FTS5, vectors (rebuilt from the files)
    plugins/<id>/              installed plugins (manifest.json, main.js, styles.css)
    snippets/*.css             CSS snippets
    config.json                workspace settings
```

- **Titles are file names**, as in Obsidian. A stable `id` in front matter keeps links and sync working across renames, and Ground fixes links in other files when a page is renamed in the app.
- **Links** are written as `[[wikilinks]]` by default (Obsidian's default); standard Markdown links are read too, and a setting switches writing to Markdown links. Images and files embed as `![[cover.png]]`.
- **Blocks map to syntax Obsidian already renders**: GFM tables and task lists, `> [!note]` callouts, foldable callouts `> [!note]-` for toggles, `#tags` and `tags:` in front matter. Anything Markdown has no syntax for (icons, covers, colours, date mentions) lives in front matter or degrades to readable text. A file never holds Ground-only markup that shows as junk in another editor.
- **Databases**: rows are notes with properties, so Obsidian Bases and Dataview read them. CSV is an export format, written on demand, not a second copy kept in the vault. Relations are `[[wikilinks]]` in properties.
- `.ground/` is safe to delete: Ground rebuilds the cache from the files, losing only edits from a synced peer that have not reached this device yet.

## Plugins

- **Package**: a folder with `manifest.json` (id, name, version, min app version, permissions), `main.js` (a plain script, not a module) and an optional `styles.css`, installed per workspace in `.ground/plugins/<id>/`. Install from a folder, a zip or a GitHub repo's latest release. Which plugins are on, and for which exact files, is kept on the device and never in the workspace: a folder from someone else can bring plugins, and none that are already on. Later: themes as plugins with only `styles.css`, and CSS snippets in `.ground/snippets/`.
- **API** (`@ground/plugin-api`, typed): commands in the command palette, panels, settings, events (page opened, pages changed, settings changed), reading, writing and making pages, fetching from permitted hosts, a question to the user's AI model, and a little storage. Later: hotkeys, slash menu items, custom blocks with a Markdown parse and serialize rule (so the file stays plain Markdown), status bar items, search, and AI tools that the AI chat and the MCP server can call.
- **Safety**: Obsidian gives plugins full access to the machine; Ground does not. Third-party plugins are off until the user turns them on for the workspace. Plugin logic runs in a Web Worker and plugin views in sandboxed iframes, talking to Ground over a message channel that enforces the permissions in the manifest (read, write, network hosts, AI). Plugins get no Tauri, shell or file system access. The user sees the permissions before enabling a plugin.
- **Speed**: plugins load after the first page is editable, and a plugin's views load only when shown, so plugins never slow the cold start.

## Key choices

| Area | Choice | Why |
|------|--------|-----|
| Editor | Plate.js (`platejs`, `@platejs/yjs`) | Notion-style blocks, slash menu, mentions, DnD, Markdown serializer, Yjs binding with custom providers |
| CRDT | Yjs | Plate binding exists; Rust port (yrs) available if sync moves to Rust |
| Local DB | `bun:sqlite` + FTS5 + sqlite-vec loadable extension | Single file, fast, no server; sqlite-vec is the maintained successor of sqlite-vss |
| Sync | iroh 1.0 (official Node.js binding) | Dial by key, hole punching with relay fallback, QUIC streams. Day-one spike under Bun; fallback is a small Rust sidecar on the `iroh` crate with the same protocol |
| Embeddings | `llama-server --embedding` sidecar, GGUF models fetched on first use | One runtime for every preset, GPU when present, no Python |
| AI | Vercel AI SDK providers | OpenAI-compatible (covers Ollama, llama.cpp, LM Studio, OpenRouter), Anthropic; keys in the OS keychain (`Bun.secrets`) |
| Desktop | Tauri 2 | Small binaries, already in the scaffold |
| File watching | `@parcel/watcher` | Native watcher on Windows, macOS and Linux, handles bulk changes like `git checkout` |
| Markdown | `@platejs/markdown` (remark) with wikilink, callout and front matter extensions | Obsidian-flavoured Markdown in and out, one serializer for files, export, import and plugins |

### Embedding presets

| Preset | Model | Size (Q8) | Dims | Notes |
|--------|-------|-----------|------|-------|
| Default | EmbeddingGemma 300M | ~330 MB | 768 (256 with Matryoshka) | Strong multilingual quality for its size; uses task prefixes |
| Long notes | nomic-embed-text v1.5 | ~140 MB | 768 | 8k context, good for long pages |
| Fastest | bge-small-en v1.5 | ~35 MB | 384 | English only, near instant on CPU |
| Best quality | Qwen3-Embedding 0.6B | ~640 MB | 1024 | Top retrieval quality, slower on CPU |

Swap flow: pick a model, it downloads, a new vector table for that model fills in the background while search keeps using the old one, then it switches and drops the old table. Sizes and dims are confirmed against the GGUF files during the search milestone.

In the browser the same four presets run through transformers.js on WebAssembly, using the models' ONNX builds from Hugging Face: EmbeddingGemma q4 without the quantized gather (217 MB, cut to 256 dims), nomic-embed-text v1.5 q8 (138 MB), bge-small-en v1.5 q8 (35 MB) and Qwen3-Embedding 0.6B q8 (625 MB). The browser keeps the files in its cache and the index in IndexedDB, so search works offline after the first download. Default downloads by itself on first start; the others when picked.

Dictation uses NVIDIA Parakeet TDT 0.6B v3 by default (ONNX, int4 encoder and int8 decoder, 409 MB, 25 European languages), run by parakeet.js on onnxruntime-web WebAssembly (its 4-bit encoder gives wrong text on WebGPU). Settings also offers Whisper small (q8, 250 MB), Whisper base (q8, 80 MB) and Moonshine base (q8, 63 MB, English only) through transformers.js. The picked model downloads when picked, or the first time someone dictates, alongside the recording, so recording never waits for it.

## Performance

Speed is a feature: Ground has to feel instant where Notion's Electron app feels slow. Every number below is a gate, measured in CI, and a commit that breaks one does not land.

| Area | Budget | How it is measured |
|------|--------|--------------------|
| Cold start | Desktop app to an editable page in under 1 s | Playwright timing from launch to first keystroke accepted |
| Typing | Under 16 ms from key press to paint on a 5,000-block page | Playwright, 200 keystrokes, p95 |
| Page open | Under 100 ms from click to rendered page, 2,000-block page | Playwright, p95 over 20 opens |
| Sidebar | 10,000 pages in the tree, scroll and expand stay at 60 fps | Playwright frame timing |
| Core reads | Tree and page reads from SQLite in under 10 ms | `bun run bench` in `apps/core` |
| Search | Full text under 30 ms, hybrid under 150 ms on 10,000 pages | `bun run bench` in `packages/search` |
| Memory | Under 200 MB for app plus core, idle with a 1,000-page workspace | Process RSS on the Windows VM |
| Web bundle | First load JS under 300 kB gzip | `bun scripts/checks/first-load.ts` after the web build, in CI |
| Installer | Windows installer under 60 MB, without embedding models | Size of the NSIS file |

How the design gets there:
- **No Electron.** Tauri uses the system WebView, so there is no bundled Chromium. The UI is a static export with no Node server at runtime.
- **Local first, no spinners.** Every read comes from the local SQLite store. The network is only for sync and AI, never on the path of opening or editing a page.
- **Heavy work stays out of the UI.** Core runs in its own process. The file mirror, indexing and embeddings are debounced, run in the background, and pause while the user types.
- **Render only what is on screen.** The pages tree, database rows, board cards and search results are virtualized. Long pages render off-screen blocks lazily.
- **Load on demand.** Code highlighting, math, tables, import, export and settings sections are dynamic imports. A new dependency over 50 kB gzip needs a reason in the commit message.
- **Fast writes.** Edits are Yjs updates appended to SQLite in one transaction. Snapshots compact them in the background, so a page opens from one snapshot plus a short tail.

## Problem reports

Ground has no server that could collect errors, so the app keeps them itself and the person decides what to send.

- **Kept on the device.** An error that nothing caught is saved for 30 days, 50 at most: an id, the message and stack, version and commit, the kind of screen, browser or app, system, size, and the last steps. Page text, page and file names, addresses, emails and keys are taken out before it is saved (`packages/core/src/problems/scrub.ts`), and a step names a button only when the label is one of the app's own.
- **Error screen.** When the app cannot go on it shows the id and the version with Copy, Reload and Report a problem. What keeps and shows errors is fetched right after the page (`apps/web/src/lib/problem-parts.ts`), so it stays out of the first load.
- **Missing files.** For about a minute after a release some new files can still be missing. A page that needs one waits 2, 10, then 40 seconds and loads again by itself before the error screen shows (`apps/web/src/lib/reload-missing.ts`). Without a connection it does not. The `missing-files` scene loses each script once.
- **Report a problem** (workspace menu, palette, Settings, error screen) shows the report, then opens a GitHub issue with it filled in. Nothing is posted by the app.
- **Desktop log.** `ground.log` in the system's log folder of the app: each start with version and commit, panics with a backtrace, and the errors of the page. Copy app log in the report puts it on the clipboard.
- **Reading a stack.** The web build has source maps, the desktop and phone apps do not carry them. `bun scripts/trace.ts <site or out folder> < report.txt` names the file and line of each frame, from a web build of the same commit.
- **Checking all of it.** An address that ends in `#test-problem` makes the app fail on purpose; so does starting the desktop app with `GROUND_TEST_PROBLEM=1`, which also makes a panic. The `problem` and `problem-report` scenes do this on every full set of screenshots.

## Milestones

| Milestone | Contents |
|-----------|----------|
| M0 Core | `apps/core`, Obsidian-compatible workspace format + `docs/format.md`, Yjs store, files written on every edit, local API with token, desktop shell starts core, iroh spike |
| M0b Two-way files | Folder watcher, external edits merged live, open any Markdown folder or Obsidian vault |
| M1 Editor and pages | Plate editor with all MVP blocks, slash menu, mentions, pages tree, trash, templates |
| M2 Databases | Schema, properties, relations, table, board, list and calendar views, filters and sorts |
| M3a Export | Markdown, CSV and assets, whole workspace or one page |
| M3b Notion import | Notion zip (Markdown and HTML) and Notion API |
| M4 Search and AI | FTS5, llama.cpp embeddings with four presets and hot swap, sqlite-vec, hybrid search, BYO AI chat with citations |
| M5 Agents | MCP server (stdio and HTTP), HTTP API docs, `ground` CLI |
| M6 Sync | iroh pairing, two-device sync of pages, databases and assets, offline merge |
| M7 Plugins | Plugin API, sandbox, install from folder, zip or GitHub, CSS snippets and themes, built-in features on the registry |
| MVP | Full test pass, installers for Windows, macOS and Linux, docs site updated |

Known risks: the iroh Node binding under Bun (the fallback is a small Rust sidecar on the `iroh` crate) and the Notion API's rate limits on big workspaces (import runs resumable in the background).

## How it ships

- `main` is always releasable. A change merges when CI is green: `bun run check` (Ultracite), `bun run check-types`, `bun run test` with the performance budgets above, and the web build.
- Every visible change lands with screenshots at 1440 and 390 wide, light and dark (`scripts/shots`).
