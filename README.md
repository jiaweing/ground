<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.png">
  <img src="docs/assets/banner-light.png" alt="Ground: open-source, local-first, AI-native Notion alternative" width="100%">
</picture></p>

Ground is a Notion-style notes app where every page is a plain Markdown file in a folder you own.

**[Website](https://ground.jiaweing.com)** · **[Download for Windows, macOS, Linux and Android](https://docs-ground.amajor.ai/docs/download)** · **[Open the web app](https://app.ground.jiaweing.com)** · **[Docs](https://docs-ground.amajor.ai)** · **[Latest release](https://github.com/jiaweing/ground/releases/latest)**

<img src="docs/assets/screenshot-desktop.png" alt="A page in Ground with to-dos, a callout, a numbered list and a code block" width="100%">

<table>
  <tr>
    <td width="72%"><img src="docs/assets/screenshot-palette.png" alt="The command palette searching page titles and content, dark theme"></td>
    <td width="28%"><img src="docs/assets/screenshot-phone.png" alt="The same page on a phone"></td>
  </tr>
</table>

## Features

- **Local-first.** Your workspace is a folder of Markdown files, readable by Obsidian, VS Code or Git. Edit a file outside Ground and the page picks it up when you switch back. There is no account, and nothing is uploaded unless you set up your own AI provider.
- **Block editor.** Slash menu, Markdown shortcuts, headings, lists, to-dos, toggles, callouts, quotes, code and tables, built on Plate.js. Drag blocks to reorder them or onto another page in the sidebar, select several and copy, duplicate or delete them together, and right-click for a block menu. Paste or drop images and files into a page. Steps in the [docs](https://docs-ground.amajor.ai/docs/editor).
- **Pages.** Nest pages in the sidebar by dragging or with Move to, and every subpage shows as a link in its parent. Select several pages to move, duplicate or trash them together, and restore them from the trash. Give a page an emoji or image icon and a colour or image cover.
- **Databases.** A note whose subpages are its rows shows them as a table, a board or a list. Filters and sorts are saved in the note, so they survive a reload, and Back and Forward step through the views. Steps in the [docs](https://docs-ground.amajor.ai/docs/databases).
- **Command palette.** `Ctrl K` / `Cmd K` searches page titles, page content and, with a search model that runs on your device, pages close in meaning. Pick from four search models in Settings.
- **Ask AI.** `Ctrl J` / `Cmd J` answers questions about your notes with a model that runs on your device (SmolLM2 in the browser, Gemma 4 through llama.cpp in the desktop app, sized to your computer's memory) or your own (OpenAI-compatible, Anthropic, Ollama or llama.cpp) and cites the pages it used; click a citation to jump to the line. The same model continues, summarizes, rewrites or translates text in a page. Setup in the [docs](https://docs-ground.amajor.ai/docs/ask-ai).
- **Files beside your notes.** PDFs, Word, Excel and PowerPoint files, pictures, video and audio in the folder are in the sidebar and open in Ground, read only. Steps in the [docs](https://docs-ground.amajor.ai/docs/files#pdfs-office-files-and-media).
- **Notion import.** Drop in the zip from Notion's Markdown & CSV export. Pages keep their nesting, databases become editable grids with each row as its own page, and links and images keep working. Steps in the [docs](https://docs-ground.amajor.ai/docs/notion-import).
- **Markdown import and export.** Import `.md` files, a zip or a folder, and export a page, its subpages or the whole workspace as Markdown.
- **Voice.** Dictate into a page on your device with Parakeet v3, Whisper or Moonshine.
- **Desktop, web and Android.** A small Tauri desktop app that opens any folder, the same app in the browser, and an Android app.
- **For AI agents.** The `ground` command and MCP server let Claude, Cursor or any MCP client list, read, search, create, edit and trash pages in your folder. Setup in the [docs](https://docs-ground.amajor.ai/docs/agents).

## Tech stack

| Part | Built with |
|------|------------|
| App | Next.js 16 (static export), React 19, Plate.js, Tailwind CSS 4, Base UI |
| Desktop | Tauri 2 |
| Data | Markdown files, Obsidian-compatible format ([docs/format.md](docs/format.md)) |
| On-device AI | transformers.js and parakeet.js in the browser, llama.cpp in the desktop app |
| Sync | `packages/sync`, a peer-to-peer engine on iroh and Yjs, for the desktop app and the `ground` command ([docs](https://docs-ground.amajor.ai/docs/sync)) |
| Tooling | Bun, Turborepo, Biome (Ultracite) |
| Docs | Fumadocs |

## Run it

Needs [Bun](https://bun.sh) 1.4.

```bash
bun install
bun run dev:web        # http://localhost:3001
```

Desktop app (needs [Rust and the Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)):

```bash
cd apps/web
bun run desktop:dev
```

## Build

```bash
cd apps/web
bun run build          # static site in apps/web/out
bun run desktop:build  # installer for your OS
```

Android app (needs the [Android SDK, NDK and Rust Android targets](https://v2.tauri.app/start/prerequisites/#android)):

```bash
cd apps/web
bun run tauri android build --apk --target aarch64 --target x86_64
```

Without `src-tauri/gen/android/keystore.properties` (`storeFile`, `keyAlias`, `password`) the APK is unsigned. On Android the workspace is the `Ground` folder in the app's own storage.

## Release

1. Set the new version in `apps/web/src-tauri/tauri.conf.json`, `apps/web/src-tauri/Cargo.toml` and `apps/web/package.json`, and merge to `main`.
2. Tag it: `git tag v0.2.1 && git push origin v0.2.1`.

The Release workflow checks that the tag matches the version, runs lint, types and tests, builds the Windows (`.exe` and `.msi`), macOS (universal `.dmg`) and Linux (`.AppImage`, `.deb`, `.rpm`) installers, the Android APK and the `ground` CLI for Linux, macOS and Windows, and publishes them as a GitHub release once every build has passed. The [Download page](https://docs-ground.amajor.ai/docs/download) links the newest release.

Installed desktop apps update themselves from that release: the workflow signs each installer and writes `latest.json`, which the app reads on start and every few hours.

To try the workflow without a release, run it by hand on a branch and leave the tag empty (`gh workflow run release.yml --ref <branch>`). The installers and the screenshots of the macOS disk image window are kept as artifacts of the run.

| Secret | Used for |
|--------|----------|
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Signs updates. The app only installs an update signed with this key (its public half is in `tauri.conf.json`). |
| `MACOS_SIGNING_P12_BASE64`, `MACOS_SIGNING_P12_PASSWORD` | The self-signed certificate "Ground Self-Signed" that signs the macOS app. |
| `ANDROID_KEY_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Signs the APK. Android only installs an update signed with the same key. |

Never replace these keys: copies of Ground that are already installed would stop taking updates.

## Contributing

Issues and pull requests are welcome.

1. Fork, branch from `main`.
2. `bun run fix` formats and lints.
3. `bun run check`, `bun run check-types` and `bun run test` must pass. CI runs them on every pull request.
4. UI changes follow [docs/design/app-ui.md](docs/design/app-ui.md) and come with screenshots at 1440 and 390 wide.

Repo conventions are in [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
