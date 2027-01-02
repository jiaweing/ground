# Ground workspace format

A Ground workspace is a folder of Markdown files that Obsidian opens as a vault, and any Obsidian vault opens in Ground without conversion. The files are the source of truth. `.ground/` is a cache that Ground rebuilds from the files when it is missing.

Version 1. Implemented in `packages/core` (`@ground/core`); the Markdown body syntax is implemented in `packages/markdown` (`@ground/markdown`).

## Folder layout

```
My Notes/
  Projects.md                  page
  Projects/                    children of Projects.md
    Launch plan.md
  Archive/                     plain folder (no Archive.md): a folder node in the tree
    Old idea.md
  Reading list.md              database: schema and views in front matter
  Reading list.base            Obsidian Bases view of the rows, written by Ground
  Reading list/
    Deep Work.md               row: one note, values in front matter
  attachments/
    cover.png
  .trash/                      trashed pages, same relative paths as before
  .ground/                     cache and settings (see below)
```

- A page is `<Title>.md`. Its child pages live in the folder `<Title>/` next to it.
- A folder with no note of the same name is a folder node. It has no file of its own until it gets an icon, cover or content in Ground, then Ground writes `<Folder>.md` next to it.
- Ignored everywhere: `.obsidian/`, `.git/`, `.ground/`, `node_modules/`, and any other path segment that starts with a dot. `.trash/` is read only as the trash.
- Only `.md` files are pages. `.base` files and other files (images, PDFs) are never pages; non-Markdown files are attachments.
- PDFs, Office files, images, video, audio and plain text beside the notes show in the sidebar after the pages and open read only (`packages/core/src/files/kinds.ts` lists the types). The top `attachments/` folder is left out there. Ground never changes these files.

## Titles and file names

The title is the file name without `.md`, as in Obsidian.

A title becomes a file name like this:
1. The characters `\ / : * ? " < > | # ^ [ ]` and control characters become a space (Windows forbids the first set, Obsidian links break on the second).
2. Runs of whitespace become one space; leading and trailing spaces and dots are removed.
3. Windows device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9`, `LPT1` to `LPT9`) get a leading `_`.
4. At most 180 characters. An empty result is `Untitled`.
5. Siblings are unique case-insensitively: a clash adds ` 1`, ` 2` and so on (`Untitled 1.md`), and the title takes the same suffix.

When step 1 to 4 changed the title, the exact title is kept in front matter as `title:`. On read, `title:` is used only while it still maps to the file name; after a rename outside Ground the file name wins.

## Front matter

YAML between `---` lines at the top of the file. Ground reads and writes these keys; it writes a key only when it has a non-default value, and it leaves every other key and its formatting untouched.

| Key | Value | Written when |
|---|---|---|
| `id` | Stable page id (`[0-9a-z_-]`, 4 to 64 chars) | Ground creates or edits the note. Notes without one get an id in the cache; it is written on the first edit in Ground, so untouched files stay byte-identical |
| `title` | Exact title | The title has characters a file name cannot hold |
| `icon` | Emoji, or a workspace path to an image | Set |
| `cover` | A page colour name (`gray`, `red`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `brand`) or a workspace path to an image | Set |
| `cover-position` | Image focus from `0` (top) to `1` (bottom) | Not `0.5` |
| `favorite` | `true` | Starred |
| `template` | `true` | The page is a template |
| `order` | Sibling sort key (fractional index string) | After a manual reorder. Pages without one sort after ordered siblings by title, in natural order |
| `created` | ISO 8601 date time | Ground creates the note |
| `database` | Schema and views | Database notes |

Every other key (`tags`, `aliases`, `cssclasses`, row values, anything a plugin wrote) is kept as is and is available to Ground as a page property. The keys above are reserved: a database property cannot use one of them as its name.

The last edit time is the file's modification time; it is not written to front matter, so edits do not churn front matter in Git.

## Body

Obsidian-flavoured Markdown, written and read by `@ground/markdown`:

| Block | Markdown |
|---|---|
| Headings, paragraphs, quotes, dividers, code | CommonMark, fenced code with a language |
| Bulleted, numbered and to-do lists | GFM lists and task lists `- [ ]`, `- [x]` |
| Tables | GFM tables |
| Callout | `> [!note]` (type from the callout, optional title after it) |
| Toggle | Foldable callout: `> [!note]-` while closed, `> [!note]+` while open, so a toggle stays open after leaving the page |
| Subpage | A paragraph holding only a link to a child page, `[[Title]]`. A page shows each of its subpages this way: one it does not link yet is added at the end of its body, and renaming or trashing a subpage updates or removes the line. A database's rows are not listed in its body. |
| Page link and mention | `[[Title]]`, `[[Title\|alias]]`, `[[Title#Heading]]`; standard `[text](Title.md)` links are read too, and a setting writes them instead |
| Image and file | `![[cover.png]]` embed, resolved by name like Obsidian |
| Date mention | Plain ISO date text, for example `2026-12-10` |
| Tags | `#tag` inline, `tags:` in front matter |

Anything Markdown cannot express (icons, covers, colours) lives in front matter or degrades to readable text. A file never holds Ground-only markup. Syntax Ground does not know is kept as is.

## Databases

A database is a note (`Reading list.md`) whose direct child notes in `Reading list/` are its rows. The note may have a body like any page.

```yaml
---
id: 0mgz2k1vqa8c7x3rt0wd
database:
  properties:
    - { id: title, name: Name, type: title }
    - id: 0mgz2k1w4n2p
      name: Status
      type: status
      options:
        - { id: 0mgz2k1w5a1b, name: Not started, color: gray, group: todo }
        - { id: 0mgz2k1w5a1c, name: Done, color: green, group: done }
    - { id: 0mgz2k1w9k3d, name: Pages, type: number }
  views:
    - id: 0mgz2k1wb7e2
      name: All
      type: table
      sorts: [{ property: 0mgz2k1w9k3d, direction: desc }]
---
```

Property types: `title`, `text`, `number` (`format`: `number`, `percent`, `currency`), `select` and `multi-select` (`options`), `status` (`options` with `group`: `todo`, `in-progress`, `done`), `date` (`includeTime`), `checkbox`, `url`, `place`, `relation` (`databaseId`). Exactly one `title` property; names are unique case-insensitively.

Views: `id`, `name`, `type` (`table`, `board`, `list`, `gallery`, `calendar`, `timeline`, `map`), and optional `filter` (`{ op: and | or, conditions: [...] }`, nested groups allowed, conditions `{ property, operator, value }`), `sorts` (`[{ property, direction: asc | desc }]`), `properties` (visible property ids in order), `groupBy` (board), `dateProperty` (calendar, and the start of a timeline's bars), `endDateProperty` (the end of a timeline's bars), `zoom` (timeline: `week`, `month` or `quarter`), `placeProperty` (map), `widths` (column widths by property id). Missing view fields take their defaults on read.

Rows are notes whose front matter holds the values by property name:

| Type | Front matter value |
|---|---|
| title | The file name (never in front matter) |
| text, url | String |
| number | Number |
| select, status | Option name |
| multi-select | List of option names |
| date | `YYYY-MM-DD`, or ISO 8601 date time when `includeTime` |
| checkbox | `true` or `false` |
| place | `Name (latitude, longitude)`, such as `Eiffel Tower, Paris (48.85826, 2.2945)`; plain `latitude, longitude` and a list of the two are read too |
| relation | List of `[[wikilinks]]` to rows of the target database |

A row's position comes from its own `order` key, like any page, so concurrent reorders on two devices merge per row instead of fighting over one list.

### `.base` file

Next to a database note Ground writes `<Title>.base` so Obsidian Bases shows the same rows: a folder filter (`file.folder == "<folder>"`), `properties` with display names, and one view per Ground view with its visible columns (`order`), its sorts and, for boards, `groupBy`. A gallery is a `cards` view there and a list a `list` view; the other kinds are tables. It is derived output, and Ground never reads it back.

The file is written the first time the views are changed in Ground, brought up to date when the views change or the database is opened, and moves with its note. It starts with the line `# Written by Ground`. A `.base` file without that line is yours, and one you save in Obsidian loses it: Ground leaves both as they are.

CSV is an export format only (written by `@ground/export` on demand); the vault keeps no CSV copy.

## Attachments

Files added in Ground go to `attachments/` with their readable name (`cover.png`, a clash becomes `cover 1.png`) and are embedded as `![[cover.png]]`. The cache indexes every non-Markdown file in the workspace by BLAKE3 hash, so the same bytes added twice reuse the existing file, and sync fetches attachments by hash. Sync sends the files in `attachments/` and the files beside the notes that Ground opens, each to the same folder and name on the other device.

## Trash

Moving a page to the trash moves its note and its children folder to `.trash/` under the same relative path, as Obsidian's "move to .trash" does. Restore moves them back (to the top level when the old parent is gone). Delete forever removes them. Files in `.trash/` are loaded as trashed pages and are not watched for edits.

## Writing and watching

- An edit in Ground reaches its file within 300 ms: debounced, written to a temp file in the same folder, then renamed over the old one.
- Ground skips the watch event of its own write by comparing the file's content hash with the hash it wrote.
- An external change (Obsidian, an editor, `git checkout`, a sync tool) is read and merged into the page's Yjs doc with origin `file`. Edits are a three-way merge of the last text Ground wrote or read (base), the file (theirs) and the current doc (ours), line by line; when both sides changed the same lines, both versions are kept, ours first, so neither edit is lost. Bulk changes are batched.
- External renames keep the page when the note's `id` (or, without an id, its exact content) matches a page that disappeared in the same batch. External deletes remove the page from Ground.
- A rename in Ground renames the note and its children folder and rewrites `[[Old title]]`, `[[Old title|alias]]`, `[[Old title#heading]]`, `![[Old title]]` and `[text](Old%20title.md)` links in other notes.
- A note Ground has not edited is never rewritten, so an untouched vault stays byte-identical.

## `.ground/`

| Path | Contents |
|---|---|
| `ground.db` | SQLite cache: Yjs updates and snapshots per doc, page index, file hashes and last written text (merge base), link index, attachment hashes. Safe to delete |
| `token` | Bearer token of the running local API, owner read and write only |
| `core.json` | Port and process id of the running local API |
| `config.json` | Workspace settings and enabled plugins |
| `plugins/<id>/` | Installed plugins (`manifest.json`, `main.js`, `styles.css`) |
| `snippets/*.css` | CSS snippets |

Deleting `ground.db` loses only Yjs history and edits from a synced peer that have not reached this device yet.

## Yjs layout

Every page, database and folder is one `Y.Doc` whose guid is the page id.

| Shared type | Name | Contents |
|---|---|---|
| `Y.XmlText` | `content` | The Plate value, as bound by `@platejs/yjs` (`doc.get('content', Y.XmlText)`); each top-level block is an embedded `Y.XmlText` |
| `Y.Map` | `meta` | `id`, `kind` (`page`, `database`, `folder`), `parentId`, `title`, `icon`, `cover` (`{ kind: color, color }` or `{ kind: image, src, offsetY }`), `favorite`, `template`, `trashedAt`, `created`, `updated`, `order` |
| `Y.Map` | `props` | Every non-Ground front matter key, by key (row values, tags, aliases) |
| `Y.Map` | `schema` | Databases: property id to property definition |
| `Y.Array` | `propertyOrder` | Databases: property ids in display order |
| `Y.Map` | `views` | Databases: view id to view |
| `Y.Array` | `viewOrder` | Databases: view ids in display order |

Values in the maps are plain JSON. A property or view definition is replaced whole, so concurrent changes to the same one resolve last writer wins, while changes to different ones merge.

Update origins are strings: `file` (watcher), `local` (store operations), `ws:<connection>` (editor socket), `sync:<peer>`, `import`, `agent`, `plugin:<id>`.
