# Ground app UI

The spec the app builds to. Goal: feels like Notion, loads like a local app. Content first, quiet chrome, every click answers in under 100 ms.

## Ground rules

- **Fills, not borders.** Separate areas with background fills and spacing. No `border-r` on the sidebar, no dividers between settings rows. Borders are allowed only on inputs and on blocks the user inserts (divider, table).
- **No blur, no glow, no gradients** in the app chrome. One shadow level (`shadow-md`) for popovers, menus, dialogs, drawers and sheets. Nothing else floats.
- **Fast motion.** Hover and fill changes 100 ms. Popovers, drawer and dialogs 150 ms ease-out, opacity plus 4 px slide. No text entrance animations. Page switches are instant from the local store: no spinner, no skeleton unless a load passes 150 ms.
- **Only what works.** A menu item, settings section or sidebar row appears only when its feature runs end to end. No "soon", no disabled teasers, no sample pages.
- **Copy.** Sentence case. Labels say the action ("New page", "Move to trash"). No helper text that restates the label.

## Type

The layout already loads Geist and Geist Mono (`apps/web/src/app/layout.tsx`), but `globals.css` points `--font-sans` at "Inter Variable", which is never loaded, so the app renders in the system fallback. Wire the scaffold font and add no new ones:

```css
/* packages/ui/src/styles/globals.css, @theme inline */
--font-sans: var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif;
--font-mono: var(--font-geist-mono), ui-monospace, monospace;
```

Geist Mono is for code blocks and inline code inside pages only. All UI text is Geist. No serif, no italic display type.

| Use | Size / line height | Weight |
|---|---|---|
| Page title | 40 / 1.2 (phone 30), tracking -0.02em | 700 |
| Heading 1 | 30 / 1.3 (phone 26) | 600 |
| Heading 2 | 24 / 1.3 (phone 22) | 600 |
| Heading 3 | 20 / 1.35 | 600 |
| Body text | 16 / 1.6 | 400 |
| Sidebar rows, menus, palette, settings | 14 / 20 | 400, active 500 |
| Section labels, hints, shortcuts | 12 / 16 | 500, `text-muted-foreground` |

The shadcn style is `base-lyra` (square corners, 12 px menu text). That is too tight for a writing app. Ground is the only consumer of `packages/ui`, so change the base components once rather than overriding at each call site: `rounded-md` on buttons, inputs, menu items and popovers, `rounded-lg` on dialogs, and `text-sm` for menu items and inputs.

## Tokens

Keep every existing token in `globals.css` for light and dark. Map the app to them like this:

| Part | Token |
|---|---|
| Page canvas | `--background` |
| Sidebar fill | `--sidebar` (light 0.985, dark 0.205, so it reads as a panel with no border) |
| Row hover / active row | `--sidebar-accent` |
| Menus, palette, dialogs | `--popover` + `shadow-md` |
| Menu item hover | `--accent` |
| Secondary text, placeholders | `--muted-foreground` (placeholder at 60% opacity) |
| Callout, code, cover chips | `--muted` |
| Primary buttons | `--primary` (ink in light, near white in dark) |
| Danger (delete forever) | `--destructive` |

Do not use `--sidebar-primary` (it is a stock blue in dark mode) or the `--chart-*` blues.

Add the brand and page colours below. Hues come from the banner and icon: green ground, blue, yellow and red file stacks, warm cream.

```css
:root {
	--brand: oklch(0.614 0.148 152.9);            /* banner green #1f9d57 */
	--brand-foreground: oklch(0.985 0 0);
	--selection: oklch(0.666 0.14 250.7 / 0.18);  /* banner blue, text and block selection */
	--drop-line: oklch(0.666 0.14 250.7);

	/* page colours: text and highlight, used by the colour menu, callouts and covers */
	--page-gray: oklch(0.55 0.01 85);       --page-gray-bg: oklch(0.95 0.005 85);
	--page-red: oklch(0.56 0.17 33);        --page-red-bg: oklch(0.95 0.03 33);
	--page-orange: oklch(0.62 0.15 55);     --page-orange-bg: oklch(0.95 0.035 60);
	--page-yellow: oklch(0.62 0.13 80);     --page-yellow-bg: oklch(0.96 0.05 90);
	--page-green: oklch(0.55 0.13 153);     --page-green-bg: oklch(0.95 0.03 153);
	--page-blue: oklch(0.55 0.14 251);      --page-blue-bg: oklch(0.95 0.025 251);
	--page-purple: oklch(0.55 0.15 300);    --page-purple-bg: oklch(0.95 0.03 300);
	--page-pink: oklch(0.58 0.17 350);      --page-pink-bg: oklch(0.95 0.03 350);
}

.dark {
	--brand: oklch(0.691 0.166 152.6);
	--brand-foreground: oklch(0.145 0 0);
	--selection: oklch(0.666 0.14 250.7 / 0.28);
	--drop-line: oklch(0.72 0.13 250.7);

	--page-gray: oklch(0.72 0.01 85);       --page-gray-bg: oklch(0.28 0.005 85);
	--page-red: oklch(0.72 0.15 33);        --page-red-bg: oklch(0.3 0.06 33);
	--page-orange: oklch(0.76 0.13 60);     --page-orange-bg: oklch(0.31 0.06 60);
	--page-yellow: oklch(0.82 0.13 85);     --page-yellow-bg: oklch(0.32 0.06 85);
	--page-green: oklch(0.74 0.13 153);     --page-green-bg: oklch(0.29 0.05 153);
	--page-blue: oklch(0.74 0.12 251);      --page-blue-bg: oklch(0.29 0.05 251);
	--page-purple: oklch(0.74 0.13 300);    --page-purple-bg: oklch(0.29 0.06 300);
	--page-pink: oklch(0.76 0.14 350);      --page-pink-bg: oklch(0.3 0.06 350);
}
```

Expose each as `--color-*` in `@theme inline`. Brand green is used sparingly: checked to-dos, the synced dot, the drop target fill at 12%, and the first-run icon. Primary buttons stay ink.

## Desktop layout (1440)

```
+--------------------+--------------------------------------------------------------+
| [G] Workspace   v  | Parent / Page title                    synced *   [*]  [...] |  44 px top bar
| Search      Ctrl K |                                                              |
| Settings           | ############### cover (optional) ######################### |
| New page    Ctrl N |                                                              |
|                    |          [icon]                                              |
| Favorites          |          Page title                                          |
|   > Roadmap        |                                                              |
| Pages              |          Body text in a 720 px column ...                    |
|   > Notes          |                                                              |
|     v Projects     |                                                              |
|         Launch     |                                                              |
|                    |                                                              |
| Import             |                                                              |
| Trash              |                                                              |
+--------------------+--------------------------------------------------------------+
  248 px, --sidebar     --background
```

## Sidebar

- **Width** 248 px, drag the edge to resize between 200 and 400 px, remembered per device. `Ctrl+\` collapses it; when collapsed, hovering the left edge shows it as an overlay.
- **Rows** 28 px tall, `px-2`, `gap-2`, `rounded-md`, 14 px text. Icon slot 20 px (the page emoji, or a `FileText` lucide icon at 16 px in `--muted-foreground` when no emoji is set). Hover: `--sidebar-accent`. Current page: `--sidebar-accent` plus weight 500.
- **Top block** in this order: workspace row (icon, name, chevron opens workspace menu), Search (`Ctrl K`), Settings, New page (`Ctrl N`). Shortcuts show right-aligned in 12 px muted text, on hover only.
- **Favorites** section shows only when at least one page is starred. Starring is from the page top bar or the row menu.
- **Pages tree.** Each level indents 12 px. A 20 px chevron toggle sits left of the icon and is visible on row hover or when expanded. An expanded page with no children shows one muted 12 px row "No pages inside". Row hover reveals two 20 px buttons at the right: `...` (rename, duplicate, add to favorites, copy link, move to, move to trash) and `+` (new subpage). Expand state is remembered.
- **Section headers** (Favorites, Pages) 12 px, weight 500, muted, 24 px tall, click to collapse.
- **Drag and drop.** Dragging a row shows a 2 px `--drop-line` between rows to reorder, or fills the target row with `--brand` at 12% to nest. Auto-expand a collapsed row after 600 ms hover.
- **Bottom block:** Import (opens the Notion import flow, only once import works) and Trash.
- **Style**, picked in Settings > General (desktop only; phones always use the drawer):
  - **Standard.** The sidebar sits flush on `--sidebar`, the page on `--background`.
  - **Inset.** The whole window is `--sidebar`; the page column floats 8 px from the top, right and bottom as a `rounded-xl` card on `--background` with `shadow-sm` and `ring-1 ring-foreground/10`.
  - **Floating.** The window is `--background`; the sidebar floats 8 px from the top, left and bottom as a `rounded-xl` card on `--sidebar` with `shadow-md` and `ring-1 ring-foreground/10`.
- **Trash** opens a popover anchored to its row, 360 px wide, 420 px max height: a filter input, then rows of title, parent path in 12 px muted, and two icon buttons: restore and delete forever. Delete forever asks once in a small confirm dialog. Empty trash shows one muted line: "Trash is empty".

## Top bar

44 px, `--background`, no border. Left: breadcrumb of page icons and titles, each a link, truncating the middle items first. Right: sync status (a 6 px dot, `--brand` when synced, `--page-yellow` while saving, `--destructive` on error, with a tooltip that says the state and last save time), favorite star, `...` page menu (full width, small text, copy link, export page as Markdown, move to trash). The bar stays fixed on every screen size, so the menu button and the save state are always in reach. The light or dark switch lives in Settings and the command palette, not in the bar.

## Page header

- **Cover.** Optional. Full main-area width, height `clamp(200px, 30vh, 280px)`, phone 160 px. Sources: a solid page colour (`--page-*-bg` in 8 swatches plus the brand green) or an image file, copied into the workspace folder. On hover, three small buttons appear bottom right, on a `--background` at 90% fill chip: Change cover, Reposition, Remove. Reposition drags the image vertically and saves the offset.
- **Icon.** Emoji or uploaded image, 72 px (phone 56). With a cover, it overlaps the cover bottom by half its height. Without a cover, the header starts 80 px from the top (phone 32 px). Click opens the emoji picker: 352 px wide, search on top, recent row, then categories, skin tone control, Remove and Upload in the header.
- **Add controls.** When the page has no icon or no cover, ghost buttons "Add icon" and "Add cover" sit above the title in 14 px muted text. They show on header hover on desktop, and always on touch devices.
- **Title.** 40 px bold, the same 720 px column as the body. Placeholder "Untitled" in `--muted-foreground` at 60%. Enter moves to the first block. The title is also the file name on disk, so it saves with the body. A new page starts as the file "Untitled" with that name selected in the title, so the first key typed replaces it.

## Editor blocks

- **Width.** Content column 720 px, centered, with at least 96 px side padding on desktop. "Full width" in the page menu removes the 720 cap and keeps the 96 px padding. Phone: 20 px side padding.
- **Spacing.** Each block has 3 px top and bottom padding and 2 px between blocks, so paragraphs sit close like Notion. Headings add top margin: H1 32 px, H2 24 px, H3 16 px, 4 px below each. The page ends with 30vh of empty space so the last line can be typed mid-screen.
- **Gutter.** On block hover, a `+` and a drag handle (`GripVertical`, 16 px) appear 48 px left of the block, muted, each a 24 px hit area. `+` opens the slash menu below a new empty block. The handle drags the block (drop line `--drop-line`) and on click opens the block menu: turn into, colour, duplicate, copy link, delete.
- **Selection.** Text selection and selected blocks use `--selection`. Selected blocks get the fill with `rounded-sm`, no outline.
- **Placeholder.** Only on the focused empty paragraph: "Type / for commands". Empty headings show "Heading 1", "Heading 2", "Heading 3".
- **Lists.** 24 px indent per level, markers in `--foreground`. To-do checkbox 16 px, `rounded-sm`; checked fill `--brand` with a white check, text goes `--muted-foreground` with line-through.
- **Toggle.** 20 px chevron rotates 90 degrees in 100 ms.
- **Quote.** 3 px left bar in `--foreground`, 14 px left padding, 18 px text.
- **Callout.** `--muted` fill (or a `--page-*-bg` the user picks), `rounded-md`, 16 px padding, emoji at 20 px.
- **Code.** Geist Mono 14 / 1.55, `--muted` fill, `rounded-md`, 16 px padding, language picker top left in 12 px muted, copy button top right on hover.
- **Inline.** Links underline with `decoration-muted-foreground/40 underline-offset-2`, hover to full colour. Inline code: Geist Mono 0.875em, `--muted` fill, `--page-red` text, 4 px x padding, `rounded-sm`.
- **Floating toolbar** on text selection: one row, 32 px buttons, `--popover` with `shadow-md`: turn into, bold, italic, underline, strike, code, link, colour, comment only when comments exist.

## Slash menu

- Opens on `/` at the cursor, 320 px wide, max 360 px tall, scrolls, `--popover`, `shadow-md`, `rounded-lg`, 4 px padding.
- Rows 32 px: a 20 px icon tile (`--muted` fill, `rounded-sm`), label 14 px, Markdown shortcut right-aligned in 12 px muted (`#`, `##`, `-`, `1.`, `[]`, `>`, ```` ``` ````, `---`). No descriptions.
- Groups, each with a 12 px muted header: Basic (text, headings 1 to 3, bulleted, numbered, to-do, toggle, quote, callout, divider, code), Media (image, file), Pages (page, link to page), and Database and AI groups once those milestones land.
- Typing filters by label and alias (`h1`, `todo`, `ul`). The first match is active. Arrow keys move, Enter inserts and removes the typed text, Esc closes and keeps it. Two typed characters with no match close the menu.
- Build on Plate's slash and inline combobox plugins; style the items to this spec.

## Command palette

- `Ctrl K` (Cmd K on macOS) and the sidebar Search row. Dialog 640 px wide, 12vh from the top, max 480 px tall, `rounded-lg`, `shadow-md`, the page dims under `--foreground` at 20% (dark 50%), no blur.
- Input 48 px, 16 px text, no border; the list starts directly under it on the same fill.
- With no query: Recent pages (last 8, icon, title, parent path in 12 px muted) and Actions.
- With a query: Pages (title matches), then Content (full-text matches with one line of context and the match in a `--page-yellow-bg` fill), then Actions. Results update per keystroke from the local index, no debounce over 50 ms.
- Actions that work today only: New page, Toggle theme, Open settings, and Import from Notion, Export workspace and Ask AI once each one works.
- Rows 36 px, active row `--accent`. Enter opens, `Ctrl Enter` creates a page with the query as its title.
- Add shadcn `command` to `packages/ui` for this.

## Settings dialog

- Desktop: 960 x 640 px (max 90vw x 85vh), `rounded-lg`. Left nav 220 px on `--sidebar` fill with 28 px rows like the sidebar; right pane `--background`, 32 px padding, content max 560 px.
- Sections, each shown only when it works: General (theme light, dark or system; sidebar style Standard, Inset or Floating as three small preview tiles, desktop only), Workspace (name, icon, folder location with Show in folder on desktop), AI (provider, API key, chat model, local embedding model with the preset list showing size and download state), Sync (this device, paired devices, pair a device), Import and export, Shortcuts.
- Row pattern: label 14 px weight 500 and an optional one-line note in 13 px muted on the left, control on the right. Rows are 20 px apart with no dividers. Group headings 13 px weight 600.
- Changes save on change, no Save button. Destructive actions (remove device, reset index) use a confirm dialog with the `--destructive` button.
- Phone: a floating sheet (see Drawers and sheets). The nav is a list; tapping a section pushes it with a back button.

## First run, empty workspace

No sample pages and no fake content. When the workspace has no pages, the main area shows one centered block, max 400 px wide:

- The Ground icon at 48 px.
- "Start your workspace" in 24 px weight 600.
- Three action rows, 48 px tall, `--muted` fill, `rounded-md`, icon left, shortcut right: New page (`Ctrl N`), Import from Notion (once import works), Open a Markdown folder (desktop only).
- One 13 px muted line with the real folder path, for example "Saved as Markdown in D:\Notes\Ground". Clicking the path opens the folder.

The sidebar shows the top block and an empty Pages section with a single muted "New page" row. Creating the first page replaces the block and focuses the title.

## Phone (390)

```
+----------------------------------+
| [=]  Parent / Page title   [...] |  44 px
|##################################|  cover 160 px
|  [icon 56]                       |
|  Page title (30 px)              |
|                                  |
|  Body text, 20 px side padding   |
|                                  |
+----------------------------------+

Drawer open:
+--------------------------+-------+
| [G] Workspace         v  |#######|
| Search                   |#######|  scrim: --foreground 30%
| Settings                 |#######|  (dark: black 50%)
| New page                 |#######|
| Pages                    |#######|
|   > Notes                |#######|
| Trash                    |#######|
+--------------------------+-------+
  min(85vw, 320px), --sidebar
```

- The sidebar becomes a floating left drawer (see Drawers and sheets): `min(85vw, 320px)`, opened by the menu button or a swipe from the left edge, closed by tapping the scrim, swiping left, or opening a page. 150 ms slide.
- Drawer rows are 36 px tall for touch; row `...` and `+` buttons are always visible, not on hover.
- Top bar 44 px: menu button, breadcrumb showing only the current page title (truncated), `...` menu. The sync dot moves into the `...` menu once that menu exists; until then it stays in the bar.
- No gutter handles. Long-press a block to open the block menu; drag after the long-press to move it.
- A 44 px toolbar sits above the keyboard while editing: `+` (slash menu), turn into, to-do, undo, hide keyboard.
- Slash menu: full width minus 16 px, max 50vh, above the keyboard. Command palette and settings are floating sheets.
- All tap targets at least 36 px, primary ones 44 px.

## Drawers and sheets

Every drawer and sheet floats as a card. The first one adds `Drawer` and `Sheet` to `packages/ui` with the float and the height cap built in, plus three tokens in `globals.css`, so call sites never add them.

- **Gap** `--drawer-gap`: 8 px from each edge it touches on phones, 12 px from `md`, plus the safe areas (`env(safe-area-inset-*)`). A bottom drawer clears the left, right and bottom edges; a side drawer clears the top, bottom and its own edge. No sideways scroll.
- **Height**: bottom drawers and bottom sheets on phones stop at half the screen, `--bottom-drawer-max-height: 50dvh`. Side sheets and side panels, left or right, are never capped: they run full height on their own side (top to bottom, minus the gap). In both, the header or handle and any action buttons stay pinned and only the body scrolls (`overflow-y: auto`, `overscroll-behavior: contain`), so the page behind never moves.
- **Corners** `--drawer-radius` (`rounded-lg`) on all four.
- **Surface** `--popover`, `ring-1 ring-foreground/10` and `shadow-md`, like menus.

## Shortcuts

| Action | Windows / Linux | macOS |
|---|---|---|
| Search / palette | Ctrl K | Cmd K |
| New page | Ctrl N | Cmd N |
| Toggle sidebar | Ctrl \ | Cmd \ |
| Toggle theme | Ctrl Shift L | Cmd Shift L |
| Settings | Ctrl , | Cmd , |

## Screenshot set for review

Each UI change brings these at 1440 and 390 wide, light and dark, from the running app with real pages (`scripts/shots` captures them):

1. First run, empty workspace.
2. A page with cover, icon, title and mixed blocks (headings, list, to-do, callout, code).
3. Slash menu open with a filter typed.
4. Command palette with a query that hits titles and content.
5. Settings, General and AI sections.
6. Phone: drawer open, and editing with the keyboard toolbar.
