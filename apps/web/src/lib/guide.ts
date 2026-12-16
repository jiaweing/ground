import { type Workspace, writeText } from "@/lib/workspace";

/** The page a new workspace opens on. */
export const GUIDE_PATH = "Getting started.md";

const DOCS = "https://docs-ground.amajor.ai/docs";

/** Where the guide is read: the keys it names, and whether there is a keyboard and mouse. */
export interface GuideDevice {
	mac: boolean;
	/** A phone or tablet: no shortcuts, taps instead of clicks and drags. */
	touch: boolean;
}

/** A key chip, written as `<kbd>` so it shows in the UI font, not as code. */
const chip = (keys: string): string =>
	`<kbd>${keys.replaceAll("\\", "\\\\")}</kbd>`;

/**
 * The guide's Markdown for a device, and `place` is where pages are saved
 * ("this browser" or "this app").
 */
export const guideText = (device: GuideDevice, place: string): string => {
	const { mac, touch } = device;
	const key = (name: string) => chip(mac ? `⌘${name}` : `Ctrl ${name}`);
	const slash = chip("/");
	const search = touch ? "Search in the sidebar" : key("K");
	const click = mac ? "⌘-click" : "Ctrl-click";
	const pointer: string[] = touch
		? [
				"- While you type, the bar above the keyboard adds a block, turns the line into another kind or a to-do, indents it or takes it back out, undoes, redoes and puts the keyboard away.",
				"- Tap a line, then the handle that shows on its left to turn the block into another kind, copy, duplicate or delete it.",
				"- **Images and files:** paste them into the page. They are saved in the `attachments` folder next to your pages.",
			]
		: [
				"- Hover a block and drag the handle on its left to move it. Click or right-click the handle to turn the block into another kind, copy, duplicate or delete it.",
				`- **Select blocks:** drag from the empty margin beside the text, press ${chip("Esc")}, or press ${key("A")} twice. Then ${chip("Delete")} removes them, ${key("C")} copies them, ${key("D")} duplicates them, dragging a handle moves them all and right-click opens their menu.`,
				"- **Images and files:** paste or drop them into the page. They are saved in the `attachments` folder next to your pages.",
			];
	const shortcuts: string[] = touch
		? []
		: [
				"## Shortcuts",
				"",
				"| Keys | What it does |",
				"| --- | --- |",
				`| ${key("K")} | Search, new page and every command |`,
				`| ${key("J")} | Ask AI |`,
				`| ${key(",")} | Settings |`,
				`| ${key("\\")} | Hide or show the sidebar |`,
				`| ${slash} | Add a block |`,
				`| ${chip("Esc")} | Select the block you are typing in |`,
				`| ${key("A")} twice | Select every block |`,
				`| ${key("D")} | Duplicate the selected blocks or sidebar pages |`,
				`| ${chip("F2")} | Rename the sidebar page with the focus |`,
				`| ${chip(mac ? "⌫" : "Delete")} | Move the selected sidebar pages to trash |`,
				`| ${chip("↑")} ${chip("↓")} ${chip("←")} ${chip("→")} | Move through the sidebar, open and close pages in it |`,
				"",
			];
	return [
		"Ground keeps your notes as Markdown files on your device. There is no account and nothing is uploaded, so Obsidian or any text editor can open the same files.",
		"",
		"> [!note]",
		"> This is an ordinary page. Edit it, tick the boxes, or move it to trash when you are done.",
		"",
		"## Try it",
		"",
		touch
			? `- [ ] Start a new line, type ${slash} and pick a block`
			: `- [ ] Press ${chip("Enter")} at the end of any line, type ${slash} and pick a block`,
		touch
			? "- [ ] Open the sidebar at the top left and make a page with its +"
			: "- [ ] Make a page with the + at the top of the sidebar",
		touch
			? '- [ ] Open Search in the sidebar and look for "trash"'
			: `- [ ] Press ${key("K")} and search for "shortcuts"`,
		"",
		"## Write",
		"",
		`- Type ${slash} on an empty line to add a block: headings, lists, to-dos, toggles, quotes, callouts, dividers, code and tables. Type a few letters after it to filter, then pick one.`,
		"- Markdown works as you type: `#` for a heading, `-` for a bullet, `1.` for a numbered list, `[]` for a to-do, `>` for a quote, `---` for a divider and ` ``` ` for code.",
		"- Wrap text in `**` for bold, `*` for italic, `~~` for strikethrough, `` ` `` for code and `==` for highlight.",
		...pointer,
		"",
		"## Pages",
		"",
		touch
			? "- **New page:** the + at the top of the sidebar."
			: `- **New page:** the + at the top of the sidebar, or ${key("K")}.`,
		`- **Subpage:** type ${slash} and pick Page, or use the + next to a page in the sidebar. It shows as a link in the page it sits under.`,
		touch
			? "- **Rename:** edit the title at the top of the page."
			: `- **Rename:** edit the title at the top of the page, right-click the page in the sidebar or the path at the top, or press ${chip("F2")} in the sidebar.`,
		touch
			? "- **Icon and cover:** tap Add icon or Add cover above the title. Tap the icon to pick another emoji or upload an image; the cover's buttons change its colour, set an image or reposition it."
			: "- **Icon and cover:** Add icon and Add cover show above the title when you point at it. Click the icon to pick another emoji or upload an image; point at the cover to change its colour, set an image or reposition it.",
		touch
			? "- **Move:** hold a page in the sidebar or tap its ⋯, then Move to and pick the page it goes into."
			: "- **Reorder:** drag a page in the sidebar above or below another, or onto it to put it inside. Move to in its menu puts it inside another page from a list.",
		...(touch
			? []
			: [
					`- **Select pages:** in the sidebar, ${click} adds a page and Shift-click selects a range. Drag, right-click or press keys to act on them all at once.`,
					"- **Link a page:** drag it from the sidebar into the text.",
					"- **Move blocks to another page:** drag a block's handle onto that page in the sidebar.",
				]),
		touch
			? "- **Delete:** ⋯ at the top right, or hold the page in the sidebar, then Move to trash. Trash in the workspace menu brings it back."
			: "- **Delete:** ⋯ at the top right or a right-click on the page in the sidebar, then Move to trash. Trash in the workspace menu brings it back.",
		"",
		"The workspace menu opens from Ground at the top of the sidebar.",
		"",
		"## Find and ask",
		"",
		`- **Search:** ${search} finds pages by title and text. Once its model has downloaded, it also finds pages by meaning, not only by matching words.`,
		touch
			? "- **Ask AI:** the sparkle button at the top right answers questions from your notes and links the pages it used. A model runs on your device and downloads the first time you ask; Settings can switch it to Ollama, llama.cpp, Anthropic or any OpenAI-compatible service."
			: `- **Ask AI:** ${key("J")} answers questions from your notes and links the pages it used. A model runs on your device and downloads the first time you ask; Settings can switch it to Ollama, llama.cpp, Anthropic or any OpenAI-compatible service.`,
		`- **Writing help:** the AI group in the ${slash} menu continues, summarizes or brainstorms. Select text and choose Ask AI to improve, shorten or translate it.`,
		"- **Dictate:** the microphone at the top right turns speech into text, on your device.",
		"",
		"## Bring your notes",
		"",
		"- **From Notion:** in Notion, open Settings, choose Export all workspace content and pick Markdown & CSV. Drop the zip into Import from Notion. Pages keep their nesting and databases become grids you can edit, with each row as its own page.",
		"- **Markdown:** Import Markdown takes `.md` files or a zip of them, for example an Obsidian vault.",
		touch
			? "- Both are in the workspace menu."
			: `- Both are in the workspace menu and in ${key("K")}.`,
		"",
		"## Where your pages are",
		"",
		`- Right now they are saved in ${place}. **Open a Markdown folder** in the workspace menu works on a folder on your computer, in Chrome, Edge and the desktop app. Each folder you open is a workspace, and the same menu switches between them.`,
		"- PDFs, Word, Excel and PowerPoint files, pictures and videos in that folder are listed below its pages and open in Ground.",
		"- A page with subpages is a file, `Page.md`, next to a folder, `Page/`, that holds them.",
		"- **Export workspace** in the workspace menu downloads your pages as Markdown.",
		"",
		...shortcuts,
		"## For AI agents",
		"",
		`The \`ground\` command and its MCP server let agents such as Claude Code read, search and edit a workspace folder. Setup is in [AI agents and the CLI](${DOCS}/agents), and everything else is in the [docs](${DOCS}).`,
		"",
	].join("\n");
};

const thisDevice = (): GuideDevice => {
	if (typeof window === "undefined") {
		return { mac: false, touch: false };
	}
	return {
		mac: navigator.userAgent.includes("Mac"),
		touch: window.matchMedia("(pointer: coarse)").matches,
	};
};

/** Writes the guide into the workspace and returns its path. */
export const writeGuide = async (workspace: Workspace): Promise<string> => {
	await writeText(
		workspace.root,
		GUIDE_PATH,
		guideText(thisDevice(), workspace.label)
	);
	return GUIDE_PATH;
};
