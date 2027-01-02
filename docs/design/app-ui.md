# Ground app UI

The spec the app builds to. Goal: feels like Notion, loads like a local app. Content first, quiet chrome, every click answers in under 100 ms.

## Ground rules

- **One surface, dim chrome.** The sidebar, the top bar and the page share `--background` in the Standard style, so the window reads as one sheet. Chrome is glyphs and muted text with no fill at rest: icon buttons sit at `--muted-foreground` 70% and sidebar rows at `--muted-foreground`, and both go to `--foreground` on hover, focus or when current. The page is the only thing at full contrast. Colour belongs to content and to states that need attention (saving, an error, recording), never to resting chrome.
- **Fills, not borders.** Nothing draws a line around or between things: no border, ring or divider on any surface, input, button, menu, card or table. Background fills, spacing and one soft shadow (`shadow-float`, for surfaces that sit above the page) carry the hierarchy. Inputs and secondary buttons are a `--foreground` 5% fill. The only lines are the two a writer types: the divider block and the bar beside a quote.
- **No blur, no glow, no gradients** in the app chrome, except under the desktop title bar (see Desktop window). One shadow level (`shadow-md`) for popovers, menus, dialogs, drawers and sheets. Nothing else floats.
- **Fast motion.** Hover and fill changes 100 ms. Popovers, drawer and dialogs 150 ms ease-out, opacity plus 4 px slide. No text entrance animations. Page switches are instant from the local store: no spinner, no skeleton unless a load passes 150 ms.
- **Only what works.** A menu item, settings section or sidebar row appears only when its feature runs end to end. No "soon", no disabled teasers, no sample pages.
- **Keyboard focus.** Rows in the sidebar, menus and the palette, and icon buttons (top bar, dialog close and back), show focus as their hover fill, never an outline box. Inputs and labelled buttons do the same: focus is a stronger fill (inputs go from 5% to 10%), never a ring.
- **Copy.** Sentence case. Labels say the action ("New page", "Move to trash"). No helper text that restates the label.
- **Scrollbars.** Invisible at rest. While the pointer is over a scroll area its thumb shows as a 4 px pill, `--foreground` at 20%, with no track and no arrow buttons (Firefox: `scrollbar-width: thin` with the same colour). Set once in `globals.css`; no surface shows the stock grey rail. From `md` up, the page scroll area reserves its scrollbar space on both sides (`scrollbar-gutter: stable both-edges`), so the column stays centred and does not jump when a page grows past the window. Below `md` it reserves nothing, so the 20 px phone padding stays 20 px.

## Type

The layout already loads Geist and Geist Mono (`apps/web/src/app/layout.tsx`), but `globals.css` points `--font-sans` at "Inter Variable", which is never loaded, so the app renders in the system fallback. Wire the scaffold font and add no new ones:

```css
/* packages/ui/src/styles/globals.css, @theme inline */
--font-sans: var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif;
--font-mono: var(--font-geist-mono), ui-monospace, monospace;
```

Geist Mono is for code blocks and inline code inside pages only. All UI text is Geist. No serif, no italic display type.

Weights stop at medium: 400 for text, 500 for titles, headings, labels and bold text in a page. Nothing is heavier, in the app or the docs. `globals.css` maps the semibold and bolder Tailwind weights to 500, so a component added later cannot bring a heavier one back.

| Use | Size / line height | Weight |
|---|---|---|
| Page title | 40 / 1.2 (phone 30), tracking -0.02em | 500 |
| Heading 1 | 30 / 1.3 (phone 26) | 500 |
| Heading 2 | 24 / 1.3 (phone 22) | 500 |
| Heading 3 | 20 / 1.35 | 500 |
| Body text | 16 / 1.6 | 400 |
| Sidebar rows, menus, palette, settings | 14 / 20 | 400, active 500 |
| Section labels, hints, shortcuts | 12 / 16 | 500, `text-muted-foreground` |

The shadcn style is `base-luma`: soft, round shapes and roomy controls. Ground keeps its own colours, Geist and the no-borders rule, and takes Luma's shapes and sizes. `packages/ui` is the only place they are set: buttons and icon buttons are pills (`rounded-4xl`, 36 px tall), inputs and dropdowns `rounded-3xl` at 36 px, text areas `rounded-2xl`, menus and popovers `rounded-3xl` with 6 px padding, menu and list rows `rounded-2xl`, dialogs, sheets and the command palette `rounded-4xl` (26 px), cards `rounded-4xl`. App screens follow the same scale: row hovers `rounded-xl` or `rounded-2xl`, icon-only buttons `rounded-full`, filled panels `rounded-2xl`, a card inset in a dialog `rounded-2xl` so its corner sits concentric with the dialog's.

## Tokens

Keep every existing token in `globals.css` for light and dark. Map the app to them like this:

| Part | Token |
|---|---|
| Page canvas | `--background` |
| Sidebar fill | `--background` in the Standard style. `--sidebar` (light 0.985, dark 0.205) only where the sidebar is a card or a frame: Inset, Floating, the hidden-sidebar peek and the Settings dialog |
| Row hover / active row | `--sidebar-accent`, an alpha fill (black 5% in light, white 8% in dark) so it reads the same on `--background` and on `--sidebar` |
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

Expose each as `--color-*` in `@theme inline`. Brand green is used sparingly: checked to-dos, the drop target fill at 12%, progress bars and the "online" and "in use" dots in Settings. Primary buttons stay ink.

## Desktop layout (1440)

```
+--------------------+--------------------------------------------------------------+
| [G] Workspace v o + | Parent / Page title                       .   [mic]   [...] |  44 px top bar
|   Notes             |                                                              |
| v Projects          |        (############ cover (optional) ############)          |
|     Launch          |                                                              |
|   Roadmap           |          [icon]                                              |
|                     |          Page title                                          |
|                     |                                                              |
|                     |          Body text in a 720 px column ...                    |
|                     |                                                              |
+---------------------+--------------------------------------------------------------+
  248 px, --background   --background     (o = Search, + = New page, . = save dot)
```

## Sidebar

- **Width** 248 px, drag the edge to resize between 200 and 400 px, remembered per device. The drag handle is the last 6 px of the sidebar and takes `--foreground` at 10% on hover and while dragging.
- **Hide.** `Ctrl+\` hides it, and so does "Hide sidebar" in the workspace menu. Hidden, the page takes the full width, a 28 px "Show sidebar" button sits first in the top bar, and moving the pointer to the left edge slides the sidebar in over the page as a floating card (8 px gap, `rounded-2xl`, `shadow-md`, 150 ms); it slides away when the pointer leaves. The card keeps the drag edge, so it resizes the same way and stays open while dragging. Hidden or shown is remembered per device.
- **Rows** 28 px tall, `gap-2`, `rounded-xl`, 14 px text in `--muted-foreground`. Text only: no default page or folder icon; the page emoji shows before the title only when one is set. Hover: `--sidebar-accent` and `--foreground` text. Current page: `--sidebar-accent`, `--foreground` text, weight 500.
- **Header**, one 44 px line and the only fixed part of the sidebar: the workspace button (the mark at 20 px, the name in 14 px weight 500, a 14 px chevron) and, at the right, three 28 px icon buttons, Page view, Search and New page, with the shortcut in the tooltip where there is one. There are no labelled Search, Settings or New page rows.
- **Workspace menu**, 224 px, opened by the workspace button: the workspaces with a check on the open one (once there are two, see Workspaces) and Open a Markdown folder (where the browser can), a divider, then Settings (`Ctrl ,`), Import Markdown, Export workspace, Getting started (opens the guide page, adding it back when it is gone), Help and docs, Source code on GitHub (with the GitHub mark), and Hide sidebar (`Ctrl \`, desktop only). Trash and Import from Notion join it once each works. Help and docs opens the docs site (docs-ground.amajor.ai) and Source code on GitHub opens the repository, each in a new tab, or in the default browser from the desktop app; the docs link back with "Open the app" in their sidebar.
- **Favorites** section shows only when at least one page is starred. Starring is from the page top bar or the row menu.
- **Pages tree.** Over 300 rows, only the rows near the visible part are drawn, so a folder with thousands of pages scrolls like a small one. Each level indents 18 px. A 20 px chevron toggle sits left of the title. A folder, or a page with pages inside, always shows it, so the tree reads without icons; on any other row it shows on hover. An expanded page with no children shows one muted 12 px row "No pages inside". Row hover reveals two 20 px buttons at the right: `...` (rename, duplicate, add to favorites, copy link, move to, move to trash) and `+` (new subpage). Right-clicking a page row opens the same menu at the pointer, and right-clicking the space below the pages offers New page. Right-clicking a page in the top bar path opens the same menu too. Expand state is remembered.
- **Page views.** The Page view button, whose icon is the view in use, and the palette ("Show pages as a list") switch between three views. The choice is kept per device. Drag, select, the menus and the keys work in all of them, in the phone drawer too.
  - **Tree**, the default: every level at once. A 1.5 px `--tree-line` branch runs from under an open row's chevron and turns with an 8 px curve into each row inside it. The branches down to the open page are `--brand`, and draw themselves in 400 ms when another page opens (at once with reduced motion). The top level has no lines.
  - **List**: one level at a time, starting where the open page is. Each row has a 14 px icon (the page's own, or one for its type) and, when something is inside, the count with a chevron at the right, which goes in.
  - **Grid**: the same level as tiles at least 92 px wide and 96 px tall (112 px on touch), a 24 px icon over a two-line 12 px title, the count at the top left and `...` at the top right.
  - Inside a level, a row on top with a back arrow and the level's name goes up, and stays in view. It has the row's menu and `+`, and a page dropped on it moves out to just below it.
- **Selecting pages.** `Ctrl`-click (`Cmd` on macOS) adds a row to the selection and Shift-click selects a range; selected rows take `--selection`. A click outside the sidebar clears it. The row menu, a drag and the keys act on every selected page ("Duplicate 3 pages", "Move 3 pages to trash"); Rename and New page inside only show for one.
- **Sidebar keys**, while a row has the focus: arrows move (Shift+arrows extend the selection), Right opens a page or goes to its first child, Left closes it or goes to its parent (in the list, Right goes inside and Left goes back up; in the grid both move between tiles; Up from the first row reaches the row that goes back up), Home and End jump, `F2` renames, Delete or Backspace moves to trash, `Ctrl+D` duplicates, `Ctrl+A` selects every shown page, `Esc` clears.
- **Workspaces** come first in the sidebar's list once there are two. Each has a 16 px icon (Ground's mark for its own pages, a folder for a folder) and its name; the open one is `--foreground`, weight 500, with a 14 px check at the right. A click switches. Hover shows `...` on a folder, with Remove from list; right-click opens the same menu. The section's header has a `+` on hover that opens a folder. The section scrolls with the pages, 12 px above them.
- **Section headers** 12 px, weight 500, muted, 24 px tall (44 px on touch), with a 12 px chevron, click to collapse, remembered per device. They show only when there is more than one section: with one workspace and no favorites the tree has no "Pages" label.
- **Drag and drop.** Dragging a row shows a 2 px `--drop-line` between rows to reorder, or fills the target row with `--brand` at 12% to nest. The top and bottom quarter of a row place before and after it, the middle nests; a database row only takes before and after. Auto-expand a collapsed row after 600 ms hover. The order is saved in each page's front matter (`order`), so it survives a reload and other apps ignore it. Several selected rows move together and the drag shows "N pages". Dropping a row into the page text inserts a link to it (`[[Title]]`, or a relative link when two pages share the title). Dragging block handles onto a sidebar page moves those blocks to the end of that page, with their relative links rewritten.
- **No bottom block.** Nothing is pinned to the foot of the sidebar; folder, import, export and Trash live in the workspace menu.
- **Style**, picked in Settings > General (desktop only; phones always use the bottom drawer):
  - **Standard.** One surface: the sidebar and the page both sit on `--background`, with no line and no fill between them.
  - **Inset.** The whole window is `--sidebar`; the page column floats 8 px from the top, right and bottom as a `rounded-2xl` card on `--background` with `shadow-sm` and no ring.
  - **Floating.** The window is `--background`; the sidebar floats 8 px from the top, left and bottom as a `rounded-2xl` card on `--sidebar` with `shadow-float` and no ring.
- **Trash** opens from the workspace menu as a popover under the workspace button, 360 px wide, 420 px max height: a filter input, then rows of title, parent path in 12 px muted, and two icon buttons: restore and delete forever. Delete forever asks once in a small confirm dialog. Empty trash shows one muted line: "Trash is empty". Moving a page to trash shows one message, "Moved to trash", with an Undo button that puts the page back where it was.

## Top bar

44 px, `--background`, no border. Left: breadcrumb of page titles in 13 px `--muted-foreground`, each a link that goes to `--foreground` on hover, truncating the middle items first; a page emoji shows before its title only when one is set. Right, all 28 px icon buttons at `--muted-foreground` 70%: Dictate (a microphone, `--destructive` while recording; see Dictation), sync status (a 6 px dot, `--muted-foreground` at 40% when saved, `--page-yellow` while saving, `--destructive` on error, with a tooltip that says the state and last save time), favorite star, `...` page menu (full width, small text, copy link, export page as Markdown, move to trash). The bar stays fixed on every screen size, so the menu button and the save state are always in reach. The light or dark switch lives in Settings and the command palette, not in the bar.

## Desktop window

No system title bar: the window is one surface. The top bar, the sidebar header and the Ask AI header drag the window; a double-click there maximizes it. Their buttons stay clickable.

- **Windows and Linux.** Minimize, maximize and close sit in the top right corner, centred on the 44 px bar: 44 x 32 px each, `rounded-full`, `--muted-foreground`, `--accent` and `--foreground` on hover; close turns `#c42b1c` with white. The topmost bar on the right (the top bar, or Ask AI when it is open) keeps 148 px free for them. Hovering maximize shows the Windows 11 snap layouts. In Inset the buttons follow the card on the right (the page, or Ask AI when it is open), 8 px in; in Floating they do while Ask AI is open.
- **macOS.** The traffic lights sit at the top left over the sidebar header, which keeps 76 px free for them; with the sidebar hidden the top bar does.
- **Side drawers** open below the bar, so the window buttons stay reachable.
- **Blur under the top bar.** The page scrolls under the top bar and fades into `--background` there, with no line. One veil, 1.6rem taller than the bar, carries the fade (100% at the window's top edge, 94, 78, 42, then 0 at its end) over two backdrop blurs: 3 px, masked out from 55% down to the end, and 14 px, masked out from 30% to 72%. Every area that scrolls under the bar (pages, databases, and the files' own scroll areas) has the bar's height as padding inside it, so it starts in full view; a page cover starts 24 px below the bar, clear of the veil. A sheet's column letters stop below the bar. The scrollbar starts below the bar. With reduced transparency the fade stays and the blur goes.
- **Seasonal effects.** On special dates 30 small particles fall along the top 48 px of the window, over the bars and under menus, and fade out at the bottom. They take no clicks. New Year's 31 December to 2 January, Chinese New Year 20 January to 18 February, Valentine's Day 14 February, St. Patrick's Day 17 March, Easter 15 March to 25 April, Halloween all October, Christmas the rest of December. Particles are the season's emoji at 8 to 18 px; Christmas is snow, `*` at up to 30 px, white in dark and `sky-600` in light. Nothing falls with reduced motion.
- The browser and the phone app are unchanged.

## Page header

- **Cover.** Optional. A rounded banner (22 px corners) over the page column, never edge to edge: 24 px wider than the text on each side, 224 px tall; on a phone 12 px from the screen edges and 144 px tall. Sources: a solid page colour (`--page-*-bg` in 8 swatches plus the brand green) or an image file, copied into the workspace folder. On hover, three small buttons appear bottom right (top right on a phone, clear of the icon), on a `--background` at 90% fill chip: Change cover, Reposition, Remove. Reposition drags the image vertically and saves the offset.
- **Icon.** Emoji or uploaded image, 72 px (phone 56). No fill behind it, also on hover and while its picker is open; under the pointer it grows slightly. With a cover, it overlaps the cover bottom by half its height. Without a cover, the header starts 80 px from the top (phone 32 px). Click opens the emoji picker: 352 px wide, search on top, recent row, then categories, skin tone control, Remove and Upload in the header. The recent row belongs to the workspace and has Edit (a press then removes an emoji; Done ends it) and Clear; a line under the grid says what went, with Undo. Arrow keys move through the grids, Delete removes the focused recent emoji, `Ctrl Z` brings it back.
- **Add controls.** When the page has no icon or no cover, ghost buttons "Add icon" and "Add cover" sit above the title in 14 px muted text. They show on header hover on desktop, and always on touch devices.
- **Title.** 40 px weight 500, the same 720 px column as the body. Placeholder "Untitled" in `--muted-foreground` at 60%. Enter moves to the first block. The title is also the file name on disk, so it saves with the body. A new page starts as the file "Untitled" with that name selected in the title, so the first key typed replaces it.

## Editor blocks

- **Width.** Content column 720 px, centered, with at least 96 px side padding on desktop. "Full width" in the page menu removes the 720 cap and keeps the 96 px padding. Phone: 20 px side padding.
- **Spacing.** Each block has 3 px top and bottom padding and 2 px between blocks, so paragraphs sit close like Notion. Headings add top margin: H1 32 px, H2 24 px, H3 16 px, 4 px below each. The page ends with 30vh of empty space so the last line can be typed mid-screen.
- **Gutter.** On block hover, a `+` and a drag handle (`GripVertical`, 16 px) appear 48 px left of the block, muted, each a 24 px hit area. `+` opens the slash menu below a new empty block. The handle drags the block (drop line `--drop-line`) and on click or right-click opens the block menu: turn into, colour, copy, duplicate (`Ctrl+D`), copy link, delete (`Del`). When the block is one of several selected, the handle drags them all and the menu acts on all of them.
- **Selection.** Text selection and selected blocks use `--selection`. Selected blocks get the fill with `rounded-sm`, no outline. Blocks are selected by dragging from the page margin (the box takes `--selection` with a `--drop-line` border at 50%), by `Esc` (the block with the caret), or by `Ctrl+A` twice (first the block's text, then every block). Shift+arrows extend it. With blocks selected: Delete or Backspace removes them, `Ctrl+C` / `Ctrl+X` copy and cut them, `Ctrl+D` duplicates, typing replaces them, and right-click opens the block menu for all of them. Right-click on text being edited keeps the browser's menu.
- **Files.** Pasting or dropping an image, video, audio or other file saves it to the workspace's `attachments/` folder and embeds it where it lands (`![[photo.png]]` in the Markdown). Dropped on a block, it goes in at the drop line. An image, video or audio shows in the page; any other file is a `--muted` row with its type icon and name, and a click opens it (see Files).
- **Pictures and videos in a page.** A click on a picture, or Enter on it, opens it over the whole window on `--background` at 90% with a blur, 12 px corners, its caption below. The bar is the one of a picture file, with previous, "2 of 5" and next in front when the page has more than one picture. The arrow keys go to the next one, `+`, `-` and `0` zoom, a double click switches between fitted and full size, and a larger picture moves with a drag. Esc or a click outside the picture closes it. On a phone a swipe left or right goes to the next one and a swipe down closes. A video has a floating bar, 44 px, `--popover`, 8 px from its edges: play, the time, the seek line, sound, volume, speed (0.5 to 2 times) and full screen. The bar fades out 2.5 seconds after the pointer last moved while the video plays. A narrow video leaves out the length and the volume line. Keys while the focus is in it: space plays, left and right seek 5 seconds, up and down set the volume, M mutes, F goes full screen. A video the browser cannot play is a file row.
- **Links** open on a click: a page, a file of the workspace, or a web address (our own sites in the same tab, others in a new one; the default browser from the apps).
- **Placeholder.** Only on the focused empty paragraph: "Type / for commands". Empty headings show "Heading 1", "Heading 2", "Heading 3".
- **Lists.** 24 px indent per level, markers in `--foreground`. To-do checkbox 16 px, `rounded-sm`, centred on the first line of text; unchecked it is a `--foreground` 15% fill with no border (25% on hover and focus), so it reads on white and on dark; checked fill `--brand` with a white check, text goes `--muted-foreground` with line-through.
- **Leaving a block.** Quote, callout and toggle hold more than one line, so they need a way out: Enter on an empty last line leaves the block and makes a plain paragraph below it. Backspace at the start of an empty first line turns the block back into a paragraph. Enter on an empty list or to-do item does the same (outdent first when nested). Markdown shortcuts work inside them (a code fence typed in a toggle makes a code block).
- **Toggle.** 20 px chevron rotates 90 degrees in 100 ms.
- **Quote.** 3 px left bar in `--foreground`, 14 px left padding, 18 px text.
- **Callout.** `--muted` fill (or a `--page-*-bg` the user picks), `rounded-2xl`, 16 px padding, emoji at 20 px.
- **Code.** Geist Mono 14 / 1.55, `--muted` fill, `rounded-2xl`, 16 px padding, language picker top left in 12 px muted, copy button top right on hover.
- **Inline.** Links underline with `decoration-muted-foreground/40 underline-offset-2`, hover to full colour. Inline code: Geist Mono 0.875em, `--muted` fill, `--page-red` text, 4 px x padding, `rounded-sm`.
- **Floating toolbar** on text selection: one row, 32 px buttons, `--popover` with `shadow-md`: turn into, bold, italic, underline, strike, code, link, colour, comment only when comments exist.

## Slash menu

- Opens on `/` at the cursor, 320 px wide, max 360 px tall, scrolls, `--popover`, `shadow-md`, `rounded-3xl`, 6 px padding.
- Rows 32 px, `rounded-2xl`: a 20 px icon tile (`--muted` fill, `rounded-md`), label 14 px, Markdown shortcut right-aligned in 12 px muted (`#`, `##`, `-`, `1.`, `[]`, `>`, ```` ``` ````, `---`). No descriptions.
- Groups, each with a 12 px muted header: Basic (text, headings 1 to 3, bulleted, numbered, to-do, toggle, quote, callout, divider, code), Media (image, file), Pages (page, link to page), AI (see AI writing; only once a chat model answers), and a Database group once that milestone lands.
- Typing filters by label and alias (`h1`, `todo`, `ul`). The first match is active. Arrow keys move, Enter inserts and removes the typed text, Esc closes and keeps it. Two typed characters with no match close the menu.
- Build on Plate's slash and inline combobox plugins; style the items to this spec.

## Command palette

- `Ctrl K` (Cmd K on macOS) and the Search button in the sidebar header. Dialog 640 px wide, 12vh from the top, max 480 px tall, `rounded-4xl`, `shadow-md`, the page dims under `--foreground` at 20% (dark 50%), no blur.
- Input 48 px, 16 px text, no border; the list starts directly under it on the same fill.
- With no query: Recent pages (last 8, icon, title, parent path in 12 px muted), Pinned, Recent searches (last 5 that opened something; a press searches again) and Actions. A pinned page shows only under Pinned. The selected row has Pin and Remove from recent at its end (always there on touch), each recent group ends with a Clear row, and a line under the list says what went, with Undo. Delete removes the selected recent row, `Ctrl Z` brings it back. Each workspace has its own lists.
- Search order, here, in Move to and in the icon picker: the same name, a name that starts with the query, one that holds it, then other words (the parents of a place, the keywords of an emoji). Of equal hits the one used last is first. Small typing mistakes count only when nothing else fits.
- With a query: Pages (title matches), then Files (name matches, at most 8, with the type icon), then Content (full-text matches with one line of context and the match in a `--page-yellow-bg` fill), then By meaning (once a search model is in use: pages close in meaning to the query, each with its title and the matching passage on one line), then Actions. Pages and Content update per keystroke from the local index, no debounce over 50 ms. By meaning waits for 3 characters and a 120 ms pause, and leaves out pages already listed above it.
- Actions that work today only: New page, Toggle theme, Open settings, Dictate (Stop dictation while recording, when a page is open), Open a Markdown folder (where the browser can pick one), Switch to each of the other workspaces, Import Markdown, Export workspace, Trash (once it holds pages), Getting started, Help and docs, and Import from Notion and Ask AI once each one works.
- Rows 36 px, active row `--accent`. Enter opens, `Ctrl Enter` creates a page with the query as its title. When the query matches an action by name, that action comes first and New page goes last in Actions, so Enter runs it.
- Add shadcn `command` to `packages/ui` for this.

## Settings dialog

- Desktop: 960 x 640 px (max 90vw x 85vh), `rounded-4xl`, laid out like the Inset sidebar: the whole dialog is `--sidebar`, the left nav (220 px, 28 px rows like the sidebar) sits on it with no fill of its own, and the right pane is an inset `--background` card (8 px from the top, right and bottom edges, `rounded-2xl`, `shadow-sm`, no ring), 32 px padding, content max 560 px.
- Sections, each shown only when it works: General (theme light, dark or system; sidebar style Standard, Inset or Floating as three small preview tiles, desktop only; Seasonal effects, desktop app only: a switch, on by default, and under it a list of the seasons with a Preview button that shows the picked one for 5 seconds; Source code, a GitHub button to the repository; Report a problem), Workspaces (where a folder can be opened: each workspace with where it is, Open or "Open now", and Remove from list for a folder, then the button Open a Markdown folder), AI (see AI settings), Sync (see Sync), Import and export (see Import Markdown, Import from Notion and Export), Agents and Plugins (see their sections), Shortcuts (the table at the end of this file, read only).
- Row pattern: label 14 px weight 500 and an optional one-line note in 13 px muted on the left, control on the right. Rows are 20 px apart with no dividers. Group headings 13 px weight 500.
- Changes save on change, no Save button. Destructive actions (remove device, reset index) use a confirm dialog with the `--destructive` button.
- Phone: a floating sheet (see Drawers and sheets) that keeps its full height on every step. It opens on the list of sections: 44 px rows with a chevron on the right. Tapping a section pushes it; the header then shows a back button and the section name.

## Problem reports

- **Error screen**, when the app cannot go on: laid out like the first run screen, 320 px wide. The mark, "Ground stopped working" and one line that saved pages are safe, a `--muted` box with the error id (mono) and the version and a Copy button, then Reload (primary) and Report a problem. When only a file is missing, as right after a release, one muted line, "Loading Ground again…", stands there first while the app loads again by itself, three times at most.
- **Report a problem** opens from the workspace menu, the palette, Settings (General) and the error screen: a 520 px dialog, a drawer on phones. It shows the whole report in a `--muted` box before anything leaves the device, then Copy details, Copy app log (desktop app only) and Open on GitHub (primary).

## Files

PDFs, Office files, pictures, video, audio and plain text in the workspace open in Ground, in the place of a page. `packages/core/src/files/kinds.ts` has the list. They are read only.

- **Sidebar.** A file is a row below the pages of its folder, with a 14 px icon of its type and its whole name. It sorts by name, has no chevron and no `+`, and does not drag. The top `attachments/` folder stays out: its files show in the pages they belong to. The row menu and the `...` in the top bar offer Open in default app and Show in folder in the desktop app, and Download in the browser.
- **View.** The file scrolls inside its own area under the top bar. PDFs, Word files and slides are white pages on `--muted` (dark: `--background`), drawn as they come near the view. A 20 px spinner shows until the first page does.
- **Bar.** A floating pill, 16 px from the bottom, 44 px tall, `--popover` with `shadow-float`: the page number, which takes another one to go to, when there is more than one page; then minus, the zoom and plus. The zoom percentage goes back to the size that fits. Pictures have the same bar, and a double click switches between fitted and full size.
- **Spreadsheets.** Column letters on a `--muted` fill, every other row `--muted` at 50%, no lines. Letters and row numbers stay in view. Text runs on over empty cells and numbers sit right, as in Excel. Sheets are pills along the bottom. Only the cells in view are drawn.
- **What cannot open** shows its icon, name, one line that says so and the actions of its menu. A PDF with a password asks for it.
- **Phone.** The same view, full screen rather than a drawer: a document needs the room.

## Workspaces

One folder is one workspace. The list starts with Ground's own pages, under the name "Ground", and grows by one with each folder the user opens. One workspace is open at a time; search, the page tree, the trash and export are about that one.

- **Switch** from the list in the sidebar, the workspace menu, the palette ("Switch to Recipes") or Settings > Workspaces. The sidebar's workspace button carries the open workspace's name. Each workspace remembers its open page and its open rows.
- **Two folders with one name** show where each is on a second line, 12 px muted.
- **History.** Opening a workspace is a step: Back returns to the page in the workspace before. The address carries the workspace (`?workspace=`) once there are two, so a reload and a second browser tab keep their own.
- **Opening.** A workspace opened before shows at once with the pages it had last time, and the list catches up once the folder is read. The first time, or when the page to show is gone, the folder is read first: nothing changes for the first 150 ms, and after that the app's frame stays, with the workspace's name, eight still bars in place of the page list, and in the page column a 20 px spinner, "Opening Recipes", the number of pages found so far, and Cancel. Cancel goes straight back to the workspace that was open, as it was.
- **When it cannot open**, the workspace that was open stays, with a message: "Recipes was not found at D:\Notes\Recipes." with Remove from list, or "Recipes could not be opened." In the browser, a folder that needs permission again shows a line with a button above the page.
- **Remove from list** leaves the files in the folder. Ground's own pages cannot be removed.

## First run, empty workspace

No sample pages and no fake content. When the workspace has no pages, the main area shows one centered block, 280 px wide:

- The Ground mark at 32 px, in `--foreground`. No heading.
- Action rows, 36 px tall (phone 44), no fill at rest, `rounded-2xl`, a 16 px icon and the label in 14 px `--muted-foreground`; hover takes `--accent` and `--foreground`: New page, Open a Markdown folder (desktop and browsers that can open folders), Import Markdown, and Import from Notion once import works.
- One 13 px line in `--muted-foreground` 70% with the real folder path, for example "Saved as Markdown in D:\Notes\Ground". Clicking the path opens the folder.

The sidebar shows its header and one muted 13 px line, "No pages yet". Creating the first page replaces the block and focuses the title.

## Phone (390)

```
+----------------------------------+
| [=]  Parent / Page title   [...] |  44 px
| (##############################) |  cover 144 px, rounded
|  [icon 56]                       |
|  Page title (30 px)              |
|                                  |
|  Body text, 20 px side padding   |
|                                  |
+----------------------------------+

Pages drawer open:
+----------------------------------+
|##################################|  scrim: --foreground 20%
|##################################|  (dark: black 50%)
| +------------------------------+ |
| |             ----             | |  grabber
| | [G] Workspace v       o   +  | |
| |   Notes                      | |
| | v Projects                   | |  rows scroll inside,
| |     Launch                   | |  at most half the screen
| +------------------------------+ |
+----------------------------------+
```

- The sidebar becomes a bottom drawer (see Drawers and sheets): the workspace header pinned on top, the page rows scrolling under it. The menu button opens it; tapping the scrim, swiping it down, Esc or opening a page closes it.
- Drawer rows are 44 px tall on a touch screen, and so are the header buttons; the row `...` and `+` buttons are always visible, not on hover. A row shows its chevron only when it has pages inside. The workspace menu leaves out Hide sidebar and the shortcut hints.
- Top bar 44 px: menu button, breadcrumb showing only the current page title (truncated), `...` menu. The sync dot is the last line of the `...` menu: the dot and "Saved at 6:59 PM", "Saving" or "Not saved" in 12 px muted. A screen with no `...` menu keeps the dot in the bar.
- One gutter handle, on the block with the caret; tapping it opens the block menu. A long press on text keeps the system text menu (select, copy, paste).
- A long press on a sidebar row, the empty space below the rows or the breadcrumb opens the same menu as a right-click; the text does not get selected.
- Page menus have Move to: a sheet listing the pages it can go into, with search and Top level, so nothing needs dragging on a phone. The 5 places used last come first, then the pinned ones, with the same buttons, keys and Undo as the command palette.
- A 44 px toolbar sits above the keyboard while editing: `+` (slash menu), turn into, to-do, outdent, indent, undo, redo, then hide keyboard at the right end. Turn into and to-do show only on text blocks; undo and redo dim when there is nothing to undo or redo. The bar follows the keyboard with `visualViewport` and keeps the caret above it; Android also gets `interactive-widget=resizes-content`.
- Slash menu, the AI writing panel, menus, pickers, popovers, dialogs, the command palette and settings all open as bottom drawers above the keyboard (see Drawers and sheets).
- All tap targets at least 44 px: see Touch.
- The page title wraps onto more lines; it never cuts off.
- The browser's own bars take the page colour (`theme-color`), following the theme picked in Settings.
- The shell keeps clear of the notch and rounded corners with `env(safe-area-inset-*)`.

## Touch

These rules follow the pointer, not the width: they apply wherever the main pointer is a finger (`pointer: coarse`), so a phone held sideways and a tablet get them in the desktop layout too. A mouse keeps the compact sizes.

- **44 px to the finger.** Every control is at least 44 px tall, and icon buttons 44 px wide. `packages/ui/src/styles/globals.css` has the three utilities: `tap` (an icon button or a pill grows to 44 x 44), `tap-h` (a row grows to 44 tall) and `tap-around` (a small control keeps its look and its tap area grows to 44 around it; the element must be positioned). The menus, selects, inputs, palette rows and switches in `packages/ui` carry them, so screens built from the kit need nothing more.
- **Kept small on purpose,** where a larger area would take taps meant for the text beside it: the sidebar chevron (40 x 44 tap area), the row `...` and `+` (32 px, 40 x 44 tap area), the to-do checkbox (40 x 32), the toggle arrow (44 x 32) and the phone block handle (24 x 44).
- **Top bars** are 48 px, so a 44 px button has room.
- **Nothing on hover only.** What a mouse shows on hover is always shown: sidebar row buttons, answer actions.
- **Pressed.** There is no hover on touch, so a pressed control dims to 60%.
- **No keyboard hints.** Shortcut labels in menus and the palette are hidden.
- **Fields are 16 px or more,** so iOS does not zoom the page when one takes focus.
- **Double tap does not zoom** (`touch-action: manipulation`); pinch still does.
- **Gestures are a second way,** never the only one: each has a button or a tab that does the same. They exist only where a screen has the matching thing. On phones tabs slide: database views and the sheets of a spreadsheet follow the finger with the fill of their tab, a tap on a tab slides the same way, and the first and last give way a little (`useTabSlide` in `packages/ui/src/hooks/use-tab-slide.ts`, `TabPanes` and `TabMark` in `packages/ui/src/components/tab-slide.tsx`). What scrolls sideways under the finger keeps it until it is at its end; a map, a slider and a field always keep it. With reduced motion the next one is there at once. A flick in the calendar view turns the month (`swipeBetween` in `apps/web/src/lib/swipe-between.ts`), so there only a tap changes the view. Resting a finger opens the menu a right-click opens (`longPress`): pages, workspaces, the breadcrumb and Trash. The menu can open right under that finger, so lifting it presses nothing. There is no pull to reload: pages are files on the device and are read again when the window comes back.

## Drawers and sheets

Every drawer and sheet floats as a card. Drawers slide fully in and out and follow the finger when swiped closed: let go past 40% of the way, or flick, and it finishes; otherwise it springs back (240 ms, `cubic-bezier(0.32, 0.72, 0, 1)`, at once with reduced motion).

**Phones (under 768 px) use one bottom drawer for everything that floats.** Every popover, dropdown menu, picker, dialog, side sheet, the command palette, the slash menu and the AI writing panel open as a bottom drawer with a handle on top, a scrim behind (the slash menu and AI panel keep the keyboard up instead), and swipe down to close. It is the same component as on desktop, not a second one: the shared `DropdownMenu`, `Popover`, `Select`, `Dialog` and `CommandDialog` in `packages/ui` mark their parts with `data-phone-drawer` (`pin`, `panel`, `handle`, `footer`, `backdrop`) and `globals.css` pins them to the bottom; `usePhoneDrawer` adds the two heights and the swipe and keeps the drawer above the keyboard (`--keyboard-inset`, `--visual-height`). A submenu opens as the next page of the same drawer with a Back row on top, as in DropDrawer. iPad and desktop keep the popover, menu, dialog and side sheet. The docs site opens its sidebar, "On this page", search and the page's Open menu as the same bottom drawer; there a tap outside closes them.

- **Gap** `--drawer-gap`: 8 px from each edge it touches on phones, 12 px from `md`, plus the safe areas (`env(safe-area-inset-*)`). A bottom drawer clears the left, right and bottom edges; a side drawer clears the top, bottom and its own edge. No sideways scroll.
- **Height**: bottom drawers on phones open at half the screen at most, `--bottom-drawer-max-height: 50dvh`, and lower when the keyboard is up. One with more to show pulls up to nearly full height, `--bottom-drawer-full-height: 94dvh`, then down to half, then closed. Its content scrolls at full height, or when the finger starts on a list that is already scrolled; a pull down from the top of the content moves the drawer. A tap on the handle (`DrawerHandle`) switches heights, and tapping or typing in a field takes the full one. A tap on the handle leaves the keyboard as it is, open or put away. A short menu keeps its own height and its handle does nothing. Maps, sliders and sideways lists keep their own drags.
- **Back on Android**: in the Android app Back closes the drawer, menu, dialog or picture viewer on top, one at a time (`packages/ui/src/lib/back.ts`, `apps/web/src/lib/android-back.ts`). With nothing open it goes to the previous page, and out of the app from the first one.
- **Last buttons**: when the buttons of a dialog end its scrolling body, `data-phone-drawer="footer"` on their row keeps them in sight at both heights. `--drawer-foot` is the body's bottom padding, 1.25rem unless set.
- **Side sheets** on tablet-width windows are never capped: they run full height on their own side (top to bottom, minus the gap). In both, the header or handle and any action buttons stay pinned and only the body scrolls (`overflow-y: auto`, `overscroll-behavior: contain`), so the page behind never moves.
- **Corners** `--drawer-radius` (`rounded-4xl`, 26 px) on all four.
- **Surface** `--popover` and `shadow-float`, no ring, like menus.

## Sync

Sync is device to device over iroh (`packages/sync`): no account, no server that holds notes. The UI shows only what the engine reports (`SyncStatus`), nothing invented. The section appears in a build only when that build can sync (desktop first).

**Settings > Sync** starts with one switch, "Sync this folder", off until the person turns it on. It is kept per folder, and only the open folder syncs. Ground's own pages do not sync: there the section is one line and an "Open a Markdown folder" button. The sync program is not in the installer, so the first time it is downloaded, with a progress bar and the size. When it cannot start, one `--destructive` line says why with "Try again", or "Start over" for a folder that was paired on another computer.

With sync on, three groups follow, top to bottom.

- **This device.** One row: "Device name", a text input (max 64 characters), saved on blur or Enter. Under it, one 13 px muted line from `relay`: "Reachable from any network" when a relay is set, "Reachable on this network only" when it is null.
- **Paired devices.** One row per device, 48 px, `--muted` fill, `rounded-2xl`, 8 px apart: a `MonitorSmartphone` icon (16 px, muted), the name in 14 px weight 500, and under it 12 px muted text: a 6 px `--brand` dot and "Online", or "Last seen 2 hours ago", or "Not seen yet" when `lastSeen` is null. A ghost "Remove" button sits at the right, on hover on desktop and always on touch. With no devices the list is one muted line: "No paired devices". Under the list, when something is held back: "2 files do not sync", which opens to each path with its reason, or the line that sync is paused while the notes are away.
- **Pair a device.** Two buttons side by side: "Show a code" (primary) and "Enter a code" (secondary). Both open the pairing dialog.

Remove asks first: title "Remove {name}?", body "It stops syncing with this device. Notes already on it stay there.", buttons Cancel and Remove (`--destructive`). The other device drops this one too, at once when online or when it next connects.

**Pairing dialog.** 440 px wide, `rounded-4xl`; a floating bottom sheet on phones. One step on screen at a time, driven by `PairingView.state`. Closing the dialog or pressing Cancel calls `cancelPairing`.

```
Show a code                      Enter a code                    Both devices
+----------------------------+   +----------------------------+  +----------------------------+
| Pair a device              |   | Pair a device              |  | Check the number           |
|                            |   |                            |  |                            |
|  +------+   7KQ2M-X9D4R    |   |  Code from the other device|  |         481 207            |
|  |  QR  |   [Copy]         |   |  [ 7KQ2M-X9D4R          ]  |  |                            |
|  +------+                  |   |                            |  |  Pairing with Jia's laptop |
|  Expires in 9:41           |   |                            |  |  Expires in 1:48           |
|                  [Cancel]  |   |        [Cancel] [Connect]  |  |   [Cancel] [They match]    |
+----------------------------+   +----------------------------+  +----------------------------+
```

| State | What shows |
|---|---|
| `starting` | The dialog opens at once with the code area empty; a spinner shows only if it takes over 150 ms. |
| `code` | The code in 28 px Geist weight 500, `tabular-nums`, letter spacing 0.06em, as two groups of five (`7KQ2M-X9D4R`), with a Copy button. Left of it the QR code at 148 px on a white `rounded-xl` tile in both themes (a QR must stay dark on white). One 13 px muted line: "Open Settings > Sync on your other device and choose Enter a code." Then "Expires in 9:41", counting down from 10 minutes. The QR shows only in builds where another Ground build can scan it; until then the tile is left out and the code is centred. |
| Enter a code | One input, 44 px tall, 18 px text, autofocus. It upper-cases as you type, adds the dash after five characters, and accepts a pasted code or QR payload. Connect is enabled when the code is complete. On devices with a camera, once scanning is built, a "Scan QR code" ghost button sits under the input. |
| `connecting` | The input is locked, Connect shows a spinner and reads "Connecting". Cancel stays. |
| `confirm` | Both screens show the same six digits in 40 px weight 500, `tabular-nums`, as two groups of three, with "Pairing with {peerName}" and "Expires in 1:48" (2 minutes). Buttons: Cancel and "They match" (primary). After this side confirms, the buttons give way to one muted line: "Waiting for {peerName}". If the other side confirmed first, a muted line above the buttons says "{peerName} confirmed". |
| `paired` | A 20 px check in `--brand`, "Paired with {peerName}", one button: Done. The device is already in the list behind the dialog, online. |
| `failed` | The step is replaced by one 14 px line and one button. No toast. |

Failure copy, by `reason`:

| Reason | Line | Button |
|---|---|---|
| `wrong-code` | "That code did not match. Check it and try again." Shown under the input in `--destructive` 13 px; the input keeps its text and stays focused. | Connect |
| `too-many-attempts` | "Too many wrong codes. Make a new code on the other device." | Close |
| `expired` | "The code ran out of time." | New code (host) or Try again (joiner) |
| `cancelled` | "Pairing was cancelled on the other device." | Close |
| `busy` | "That device is already pairing with another one." | Try again |
| `unreachable` | "Could not reach the other device. Check that both are online." | Try again |
| `lost` | "The connection dropped. Check that both devices are online." | Try again |
| `self` | "That code is from this device. Enter it on the other one." | Close |
| `protocol` | "The two devices run different versions of Ground. Update both." | Close |
| `save-failed` | "Paired, but this device could not save it. Check the workspace folder is writable." | Try again |

**Top bar dot** with at least one paired device: the tooltip gains a second line, "2 of 2 devices online" or "No devices online, edits sync when one is back". When sync stopped it is "Sync stopped, see Settings > Sync". The dot colour still follows the save state; being offline is normal for a local-first app and is not an error colour.

## AI settings

Settings > AI. Keys go to the OS keychain and are never shown again after saving. Two groups.

- **Chat model.**
  - Provider: a picker with On this device (the default), OpenAI-compatible, Anthropic, Ollama, llama.cpp.
  - On this device: a Model picker (the same select as the search model) and nothing else; picking saves at once and downloads the model when missing, with the progress bar and Cancel under the picker, "Downloads the first time you ask." until then, and "Delete unused downloads" for the others. In the browser it lists the transformers.js demo models: SmolLM2 1.7B (default, 1.1 GB), Llama 3.2 1B, Qwen3 0.6B (570 MB, fastest). In the desktop app it lists Gemma 4 E2B, E4B (default, or E2B when E4B does not fit), 12B and 26B, each with its size at the picked quantization; models this computer cannot hold are disabled with "Needs more memory than this computer has". Under the picker one 12 px muted line names the quantization and why: "Quality Q5_K_M, picked for this computer's 16 GB of memory and a graphics card with 8 GB." The rules are in `lib/chat-models.ts` (pickQuant).
  - Ask AI with the model still downloading shows "Downloading the chat model, once" and the progress bar where the answer goes.
  - The other providers:
    - Base URL: shown for all but Anthropic, prefilled for Ollama (`http://localhost:11434/v1`) and llama.cpp (`http://localhost:8080/v1`).
    - API key: a password input. Once saved the row reads "Saved" with Replace and Remove buttons. Hidden for Ollama and llama.cpp.
    - Model: a picker filled from the provider's model list once the key works (a saved name the list lacks stays first); free text when the provider has no list.
    - Test: a secondary button. The result sits beside it: a `--brand` check and "Works", or the provider's own error text in `--destructive`.
- **Search model.** Runs on the device. In the browser it runs through transformers.js on WebAssembly: the model downloads once from Hugging Face, the browser keeps it, and search then works offline. In the desktop app on a computer, llama.cpp runs Default outside the window (`lib/embed-native.ts`), and the window runs it only when that fails. The index lives in the browser's IndexedDB, one per workspace and model. A picker (the shared select, 40 px tall, `--muted` fill) of the four presets from `docs/plan.md`: closed, it shows the name and, in 12 px muted, model, size and one note ("Default", "EmbeddingGemma 300M, 331 MB, multilingual"); open, each option has the name over that line, "Downloaded" beside names already in this browser, and a check on the one in use. There is no Download button: picking a preset downloads it when missing, indexes the workspace with it and puts it in use, while search keeps using the old one until it finishes; the first model is in use at once and finds the pages it has read so far, the ones opened last first. During a download or an index build the picker is disabled and under it sit "Downloading" or "Indexing 1,240 of 8,000 pages" in 12 px muted, the progress bar and Cancel.

The progress bar: 4 px tall, `rounded-full`, `--foreground` at 10% for the track and `--brand` for the fill.

Under the picker: "Rebuild index" (secondary; confirm dialog with the `--destructive` button), and "Delete unused downloads (173 MB)" once presets other than the one in use are downloaded.

Default downloads by itself once the workspace has a page besides Getting started, then indexes the workspace and goes into use, so search by meaning works without a visit here and a first look at Ground costs no download. It starts only while no model is in use, not on mobile data, when the browser asks to save data or the connection is 2G, and never again once the user cancels a download or an index build. The other presets download when picked.

- **Voice model.** The model that writes down dictation, in the same picker: Parakeet v3 (the default; 409 MB, 25 European languages), Whisper small (250 MB), Whisper base (80 MB) and Moonshine base (63 MB, English only). Picking one downloads it when missing, with the progress bar and Cancel under the picker (no Cancel while a recording waits for it); the picked model also downloads by itself the first time you dictate, and until then the picker reads "Downloads the first time you dictate." under it. "Delete unused downloads" removes the others. The picker is disabled while a recording is open or waits to be written down.

- **Pickers.** Every select in the app is the shared shadcn select on Base UI (`packages/ui/src/components/select.tsx`): `--muted` fill, a chevron on the right, a `--popover` list with `shadow-float`, the highlighted option in `--accent` and a check on the picked one. Dates use the shared date picker (`apps/web/src/components/date-picker.tsx`): the same `--muted` field, a calendar in a popover and a line on top to type the date; a typed date is set on Enter or when the calendar is left, and Esc drops it. Never the browser's own date field or select.

## Dictation

Speak into the open page. The microphone in the top bar or Dictate in the command palette starts it; the same button or Stop ends it.

- **Recording starts at once.** The browser asks for the microphone the first time. The voice model is never on the path: when it is missing it downloads alongside the recording, and the recording waits for it.
- **Where the words go.** Where the caret was when recording started, with a space after a word; the spot moves along with edits made meanwhile. With no caret, a new paragraph at the end of the page (an empty last paragraph is filled instead). If the page was closed in between, the words are added to the end of its file and a toast says "Added to Trip plan". If even that fails, a toast keeps the words with a Copy button.
- **The bar.** Fixed at the bottom centre, 44 px tall, `rounded-full`, `--popover` fill with `shadow-lg`. While recording: a pulsing 8 px `--destructive` dot, the time ("0:07"), "Voice model" in 13 px muted with a 64 px progress bar while it downloads, then Stop (`--foreground` fill) and a cancel (x) icon button that throws the recording away. After Stop: a spinner and "Getting the voice model" with an 80 px progress bar until it is ready, then "Writing it down". When the model cannot load: "The voice model could not load" with Try again and Discard; the recording is kept until one is chosen.
- Silence and sounds that are not words are left out; a recording with nothing in it shows "Nothing was heard". Leaving the page while a recording is not written down yet asks first.
- The model leaves memory after 5 minutes without dictation and loads again from the browser cache.

## AI chat

Shows from the start with the model on this device; with another provider, only once it answers its Test.

- **Open** with `Ctrl J` (Cmd J), the "Ask AI" palette action, or a `Sparkles` icon button in the top bar, left of the sync dot.
- **Desktop.** A right panel, 400 px, full height, no border, that follows the sidebar style: in Standard on `--background` like the page, in Inset a second card like the page column, in Floating a card like the sidebar, 8 px from the top, right and bottom. The page column narrows to make room and keeps its 720 px text column while the window allows. Under 1100 px window width it is a floating right side sheet (see Drawers and sheets); on phones it is a bottom drawer, half the screen tall, the composer pinned at its foot.
- **Header** 44 px: "Ask AI", then icon buttons for new chat, past chats (a menu of the last 20, titled by first question) and close.
- **Messages.** Your question: `--muted` fill, `rounded-3xl`, 8 x 16 px padding, right aligned, max 85% width. The answer: plain text on the panel fill, 14 / 22, no bubble, Markdown rendered with the editor's block styles at 14 px. Text streams in as it arrives, with no typing dots and no entrance animation.
- **Citations.** Each claim from the notes ends with a numbered chip (`1`, 12 px, `--muted` fill, `rounded-sm`, 16 px tall). Under the answer, "Sources" in 12 px muted, then one 28 px row per source: page icon, page title, and the cited line truncated in muted text. Click a chip or a row to open the page, scroll to the block and hold `--selection` on it for 1 s.
- **Answer actions**, on hover under the answer (always on touch): Copy, Insert into page (adds the answer as blocks at the cursor), Retry.
- **Composer**, pinned to the bottom: a text area that grows from 1 to 6 lines, `--muted` fill, `rounded-3xl`, no border, placeholder "Ask about your notes". Left under it a scope chip that toggles "All pages" and "This page". Right a 28 px primary send button; while an answer streams it becomes Stop. Enter sends, Shift Enter adds a line.
- **Errors** show in the thread as one line in `--destructive` with the provider's message and a Try again button, the same label as in AI writing. No toast.

## AI writing

Writes and edits text in the page with the chat model. Like AI chat, nothing shows until a chat model answers.

- **Write.** The slash menu's AI group: Ask AI (opens the prompt), Continue writing, Summarize page, Find action items (as to-dos), Brainstorm ideas. The model gets the page with a cursor mark where the text goes.
- **Edit.** Selecting text shows an "Ask AI" pill (36 px, `rounded-full`, `--popover`, `shadow-float`): above the selection with a mouse, below it on touch so it clears the system menu. It opens the prompt with Improve writing, Fix spelling and grammar, Make shorter, Make longer, Simplify, Translate.
- **Panel.** Under the block or selection, 400 to 560 px wide, `rounded-3xl`, `--popover`, `shadow-float`; on phones it is a bottom drawer just above the keyboard. Prompt step: a text field ("Tell AI what to write" or "Tell AI how to change it") over the action list; typed text adds an "Ask: …" row first. Arrow keys move, Enter runs.
- **Result.** The text streams into the panel with headings, bullets and to-dos shown plainly, and a Stop button. When done: "Ask for changes" field (each change keeps the earlier rounds), Insert (or Insert below), Replace selection for edits, Try again and Discard. Inserting is one undo step. Esc closes.
- **Errors** show in the panel as one `--destructive` line with the provider's message, plus Try again.

## Databases

A database is a page whose rows are pages. It uses the page header (cover, icon, title) and then a view bar.

- **View bar** 36 px, under the title. Left: one tab per view (type icon 16 px, name 14 px; the active tab has `--accent` fill, `rounded-xl`, weight 500), then `+` to add a view (table, board, list, gallery, calendar, timeline, map). A view that goes by a property the database lacks adds it. Right: Filter, Sort, a search icon that opens an inline 200 px input, `...` (rename, duplicate, delete view, properties), and a small primary "New" button.
- **Filters and sorts** open as 320 px popovers. Each rule is one row: property, condition, value, remove. When set, they show under the view bar as 28 px chips on `--muted` ("Status is Doing"); click a chip to edit it.
- **Table.** Header row 32 px: property type icon and name in 13 px muted. Rows 36 px, 8 px cell padding, text truncates. No rules: the header row is a `--muted` fill and every other row is `--muted` at 50%. Row hover: `--muted`. The title cell shows an "Open" button on hover. Drag a header edge to resize (min 120 px); drag a header to reorder. A `+` after the last header adds a property. The last row is "+ New" in muted text. Under it, the row count in 12 px muted.
- **Board.** Grouped by a select or status property. Columns 272 px wide, 8 px apart, each a `--muted` fill `rounded-2xl` panel with 8 px padding. Column header: the option chip and a count. Cards: `--background` fill, `rounded-xl`, 8 x 12 px padding, title 14 px weight 500, up to three properties under it in 12 px. No card shadow and no card border: the fill change carries it. Drag cards between and within columns with the `--drop-line`. "+ New" at the foot of each column.
- **List.** Rows 36 px: page icon, title, then up to three properties right aligned in 13 px muted. Hover `--muted` at 50%.
- **Gallery.** Cards on `--muted`, `rounded-2xl`, at least 224 px wide (two columns on phones), 12 px apart. The top is 144 px (112 px on phones): the row's cover, else the first lines of its text in 12 px on `--background`, else its icon. Under it the title in 14 px weight 500, up to two lines, then up to three properties in 12 px. The whole card opens the row; `...` shows on hover.
- **Calendar.** By a date property. Header: month and year in 16 px weight 500, then previous, next and Today buttons. A seven column month grid with no lines: each day is a `--muted` 50% tile, `rounded-xl`, 2 px apart, at least 112 px tall, day number 12 px in the top right; today's number sits in a 20 px `--brand` circle. Rows show as 24 px `--muted` chips that truncate; more than three in a day become "+2 more", which opens a popover list. Drag a chip to another day to change its date. Click an empty day to add a row on that date. Shift and an arrow key moves the focused chip. Rows without a date are counted in the header and get one in a popover. On phones a day is a 52 px tile with up to three dots, and the picked day lists its rows under the month.
- **Timeline.** By a start and an end date. Header: Week, Month, Quarter, then earlier, Today and later. Titles stay in a 208 px column (112 px on phones) while the days scroll sideways: 72, 24 or 6 px each. Lines are 36 px with a 28 px bar, `rounded-lg`, in the colour of the row's status; a 1 px `--brand` line marks today. Drag a bar to move it, its edges to change one date. A bar out of sight has an arrow at the edge that scrolls to it. A row without a date has a line that sets it where it is clicked.
- **Map.** By a place property, `rounded-2xl`, at most 640 px tall. Light and dark OpenFreeMap styles. A row is a 32 px `--brand` circle, or its icon on `--popover`, with its title under it; markers nearer than 56 px become one with their number. A click opens a 256 px popover with Open and Change place. Zoom in, zoom out and show all sit top right. The place dialog searches only when asked to, and can take the middle of the map. Without a connection the rows are a list with their places.
- **Property values.** Select, multi-select and status are chips: `--page-*-bg` fill, `--page-*` text, `rounded-sm`, 20 px tall, 12 px text, 6 px side padding; status adds a 6 px dot. Checkbox is the to-do checkbox. Dates read "12 Dec 2026". URLs are links. A relation is a chip with the page icon and title on `--muted`. Empty cells stay empty: no "Empty" text.
- **Editing a cell.** Click to edit in place. Select types open a 240 px popover: a filter input, the options, and "Create {typed text}" as the last row.
- **Opening a row.** Click the title or "Open": on desktop the row page opens in a 560 px floating right side sheet with a button to open it full page; on phones it opens full page. A row page lists its properties above the body: 32 px rows, a 160 px muted label with the type icon, the value editable in place.
- **Inline database.** A database placed inside a page is a block: its name in 16 px weight 500, the same view bar, and the view at the 720 px column width; a table wider than the column scrolls sideways inside its block.
- **Phone.** Tables scroll sideways with the title column pinned. Board columns are 85vw wide and snap. The view bar scrolls sideways; Filter and Sort open as bottom sheets.
- **Large databases.** Rows, cards and calendar chips are virtualized; nothing shows a spinner for local data.

## Import Markdown

Brings `.md` files from anywhere into the workspace. Entry points: the workspace menu, Settings > Import and export, the palette action, and the first-run row.

- **Dialog** 560 px wide, one step at a time.
  1. **Source.** 64 px rows on `--muted`: "Markdown files or a zip" ("Drop .md files or a zip here, or choose files"), and "A folder" ("Keeps its subfolders, images and files", only in browsers that can pick a folder). The files row is also a drop target: on drag-over it takes `--brand` at 12%. No dashed border. Under the rows, one 13 px muted line: pages land at the top of the workspace and keep their nesting, and a name already in use gets a number.
  2. **Progress.** "Importing 12 of 40" with a 2 px `--brand` bar.
  3. **Result.** "Imported 40 pages and 6 files". If anything was skipped (system files such as `__MACOSX` or `.DS_Store`, unreadable entries): "3 items skipped", which expands to a list with the reason for each. One primary button: "Open imported pages".
- Images and other files keep their paths next to the pages that link to them. Imported pages join search right away.

## Import from Notion

Entry points, all shown only once import works: the workspace menu, the first-run row, the palette action, and Settings > Import and export.

- **Dialog** 560 px wide, one step at a time.
  1. **Source.** Two 64 px rows on `--muted`: "Connect Notion" (icon, label, 13 px muted line "Paste an integration token") and "Notion export zip" ("Drop the zip here or choose a file"). The zip row is also a drop target: on drag-over it takes `--brand` at 12%. No dashed border.
  2. **Token** (Connect only). One password input, a link "Where to find the token" to the docs page, and Continue. A bad token shows Notion's error under the input in `--destructive`.
  3. **Pick.** What was found: "128 pages, 6 databases" in 14 px weight 500, then the top-level pages as a checklist, all ticked. Primary button "Import".
  4. **Progress.** "Importing 412 of 1,280" with a 2 px `--brand` bar. The dialog can be closed; the import carries on in the background and survives a restart. While it runs, one 28 px row at the foot of the sidebar shows the same count in 12 px muted and the same bar along its bottom edge; it goes away when the import ends.
  5. **Result.** "Imported 1,280 pages and 6 databases". If anything was skipped: "3 items skipped", which expands to a list with the reason for each. One primary button: "Open imported pages".
- Imported pages keep their nesting and land at the top level of the workspace.

## Export

Since the workspace is already a folder of Markdown, export is for sharing a copy.

- **Entry points.** The page `...` menu ("Export"), the workspace menu and the palette ("Export workspace"), and Settings > Import and export.
- **Settings > Import and export** shows the workspace first (the folder, with "Show in folder" on desktop, or "Kept in this browser"), then rows in the settings row pattern: Import Markdown (button "Import"), Export workspace (button "Export"), and Import from Notion once it works.
- **Dialog** 440 px wide, What (This page, This page and subpages, Whole workspace, as 36 px radio rows), then "Include images and files" in the settings row pattern (a switch, on by default), then one 13 px muted line "Format: Markdown. More than one file downloads as a zip." (a Format row with Markdown and CSV joins once databases exist). Primary button "Export".
- **Result.** In the browser the file downloads, then a toast: "Exported 214 pages". Desktop opens the system save dialog, then the same toast with a "Show in folder" action.
- **Printing** (Ctrl P in the browser) gives the whole page on as many sheets as it needs, without the sidebar, Ask AI, the top bar and the window buttons.

## Agents

Settings > Agents, shown once the local API, MCP server or CLI ships in that build (desktop).

- **Local API.** A switch "Let other apps read and write this workspace", off by default. When on: the address (`http://127.0.0.1:port`) with Copy, and the token as dots with Copy and "New token" (confirm dialog; old token stops working).
- **MCP.** A read-only code block with the config snippet for an MCP client and a Copy button, on `--muted` in Geist Mono (it is code, so mono is right here).
- **CLI.** One line with the install command and Copy.

## Plugins

Settings > Plugins.

- **Installed.** One 56 px row per plugin on `--muted`: name 14 px weight 500, version and author in 12 px muted, a switch at the right, and `...` (settings, when the plugin has any; check for update; remove).
- **Turning one on** opens a confirm dialog that lists what it asks for in plain words ("Read your pages", "Change your pages", "Connect to api.example.com", "Use your AI model"), with Cancel and "Turn on". Third-party plugins are off until this is confirmed, and again after their files change.
- **Removing one** asks first: its files, settings and stored values go, pages stay.
- **Add a plugin.** A menu button with: From a folder, From a zip, From GitHub (one input for `owner/repo`). "From a folder" is left out on phones. Errors show under the input.
- **Panel.** A plugin's panel takes the place of Ask AI: on the right, in a side sheet or in a bottom drawer. One of the two is open at a time. It opens from the command palette.
- **Themes and snippets** (not built yet). A select for the theme (Default plus installed themes) and a list of CSS snippets from `.ground/snippets/`, each with a switch.

## Shortcuts

| Action | Windows / Linux | macOS |
|---|---|---|
| Search / palette | Ctrl K | Cmd K |
| New page | Ctrl N | Cmd N |
| Toggle sidebar | Ctrl \ | Cmd \ |
| Toggle theme | Ctrl Shift L | Cmd Shift L |
| Settings | Ctrl , | Cmd , |
| Ask AI (once chat works) | Ctrl J | Cmd J |
| Rename sidebar page | F2 | F2 |
| Duplicate blocks or sidebar pages | Ctrl D | Cmd D |
| Trash sidebar pages | Delete | Backspace |

## Screenshot set for review

Each UI change brings these at 1440 and 390 wide, light and dark, from the running app with real pages (`scripts/shots` captures them):

1. First run, empty workspace.
2. A page with cover, icon, title and mixed blocks (headings, list, to-do, callout, code).
3. Slash menu open with a filter typed.
4. Command palette with a query that hits titles and content.
5. Settings, General and AI sections.
6. Phone: drawer open, and editing with the keyboard toolbar.
7. Sync: the Sync section with a paired device, and the pairing dialog at the code, number and failed steps.
8. AI chat with an answer that cites two pages.
9. A database in table, board and calendar views.
10. Notion import at the pick, progress and result steps.
