import { type Workspace, writeText } from "@/lib/workspace";

/** The page a new workspace opens on. */
export const GUIDE_PATH = "Getting started.md";

const DOCS = "https://docs-ground.amajor.ai/docs";

/**
 * The guide's Markdown. `mac` picks ⌘ or Ctrl for the shortcuts, and `place`
 * is where pages are saved ("this browser" or "this app").
 */
export const guideText = (mac: boolean, place: string): string => {
	const key = (name: string) => (mac ? `⌘${name}` : `Ctrl ${name}`);
	return [
		"Ground keeps your notes as Markdown files on your device. There is no account and nothing is uploaded, so Obsidian or any text editor can open the same files.",
		"",
		"> [!note]",
		"> This is an ordinary page. Edit it, tick the boxes, or move it to trash when you are done.",
		"",
		"## Try it",
		"",
		"- [ ] Press Enter at the end of any line, type `/` and pick a block",
		"- [ ] Make a page with the + at the top of the sidebar",
		`- [ ] Press \`${key("K")}\` and search for "shortcuts"`,
		"",
		"## Write",
		"",
		"- Type `/` on an empty line to add a block: headings, lists, to-dos, toggles, quotes, callouts, dividers, code and tables. Type a few letters after it to filter, then press Enter.",
		"- Markdown works as you type: `#` for a heading, `-` for a bullet, `1.` for a numbered list, `[]` for a to-do, `>` for a quote, `---` for a divider and ` ``` ` for code.",
		"- Wrap text in `**` for bold, `*` for italic, `~~` for strikethrough, `` ` `` for code and `==` for highlight.",
		"- On a computer, hover a block and drag the handle on its left to move it. Click or right-click the handle to turn the block into another kind, duplicate or delete it.",
		`- **Select blocks:** drag from the empty margin beside the text, press Esc, or press \`${key("A")}\` twice. Then Delete removes them, \`${key("C")}\` copies them, \`${key("D")}\` duplicates them, dragging a handle moves them all and right-click opens their menu.`,
		"- **Images and files:** paste or drop them into the page. They are saved in the `attachments` folder next to your pages.",
		"",
		"## Pages",
		"",
		`- **New page:** the + at the top of the sidebar, or \`${key("K")}\`.`,
		"- **Subpage:** type `/` and pick Page, or use the + next to a page in the sidebar. It shows as a link in the page it sits under.",
		"- **Rename:** edit the title at the top of the page, or right-click the page in the sidebar.",
		"- **Reorder:** drag a page in the sidebar above or below another, or onto it to put it inside.",
		"- **Delete:** ⋯ at the top right, then Move to trash. Trash in the workspace menu brings it back.",
		"",
		"The workspace menu opens from Ground at the top of the sidebar.",
		"",
		"## Find and ask",
		"",
		`- **Search:** \`${key("K")}\`, or Search in the sidebar, finds pages by title and text. Once its model has downloaded, it also finds pages by meaning, not only by matching words.`,
		`- **Ask AI:** \`${key("J")}\` answers questions from your notes and links the pages it used. A model runs on your device and downloads the first time you ask; Settings can switch it to Ollama, llama.cpp, Anthropic or any OpenAI-compatible service.`,
		"- **Writing help:** the AI group in the `/` menu continues, summarizes or brainstorms. Select text and choose Ask AI to improve, shorten or translate it.",
		"- **Dictate:** the microphone at the top right turns speech into text, on your device.",
		"",
		"## Bring your notes",
		"",
		"- **From Notion:** in Notion, open Settings, choose Export all workspace content and pick Markdown & CSV. Drop the zip into Import from Notion. Pages keep their nesting and databases become grids you can edit, with each row as its own page.",
		"- **Markdown:** Import Markdown takes `.md` files or a zip of them, for example an Obsidian vault.",
		`- Both are in the workspace menu and in \`${key("K")}\`.`,
		"",
		"## Where your pages are",
		"",
		`- Right now they are saved in ${place}. **Open a Markdown folder** in the workspace menu works on a folder on your computer instead, in Chrome, Edge and the desktop app.`,
		"- A page with subpages is a file, `Page.md`, next to a folder, `Page/`, that holds them.",
		"- **Export workspace** in the workspace menu downloads your pages as Markdown.",
		"",
		"## Shortcuts",
		"",
		"| Keys | What it does |",
		"| --- | --- |",
		`| \`${key("K")}\` | Search, new page and every command |`,
		`| \`${key("J")}\` | Ask AI |`,
		`| \`${key(",")}\` | Settings |`,
		`| \`${key("\\")}\` | Hide or show the sidebar |`,
		"| `/` | Add a block |",
		"| `Esc` | Select the block you are typing in |",
		`| \`${key("A")}\` twice | Select every block |`,
		`| \`${key("D")}\` | Duplicate the selected blocks |`,
		"",
		"## For AI agents",
		"",
		`The \`ground\` command and its MCP server let agents such as Claude Code read, search and edit a workspace folder. Setup is in [AI agents and the CLI](${DOCS}/agents), and everything else is in the [docs](${DOCS}).`,
		"",
	].join("\n");
};

const onMac = (): boolean =>
	typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** Writes the guide into the workspace and returns its path. */
export const writeGuide = async (workspace: Workspace): Promise<string> => {
	await writeText(
		workspace.root,
		GUIDE_PATH,
		guideText(onMac(), workspace.label)
	);
	return GUIDE_PATH;
};
