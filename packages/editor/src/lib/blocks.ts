/** Block kinds the editor can insert or turn a block into. One catalog for the slash menu, turn-into and the phone toolbar. */
export const BLOCK_KINDS = [
	"p",
	"h1",
	"h2",
	"h3",
	"ul",
	"ol",
	"todo",
	"toggle",
	"blockquote",
	"callout",
	"hr",
	"code_block",
	"table",
	"img",
	"file",
	"page",
	"page_link",
] as const;

export type BlockKind = (typeof BLOCK_KINDS)[number];

export type BlockGroup = "Basic" | "Media" | "Pages";

export interface BlockItem {
	aliases: readonly string[];
	group: BlockGroup;
	kind: BlockKind;
	label: string;
	/** Markdown shortcut shown right-aligned in the slash menu. */
	shortcut?: string;
	/** Whether the kind can be applied to an existing text block (turn into). */
	turnInto: boolean;
}

export const BLOCK_ITEMS: readonly BlockItem[] = [
	{
		aliases: ["paragraph", "plain"],
		group: "Basic",
		kind: "p",
		label: "Text",
		turnInto: true,
	},
	{
		aliases: ["h1", "title"],
		group: "Basic",
		kind: "h1",
		label: "Heading 1",
		shortcut: "#",
		turnInto: true,
	},
	{
		aliases: ["h2", "subtitle"],
		group: "Basic",
		kind: "h2",
		label: "Heading 2",
		shortcut: "##",
		turnInto: true,
	},
	{
		aliases: ["h3"],
		group: "Basic",
		kind: "h3",
		label: "Heading 3",
		shortcut: "###",
		turnInto: true,
	},
	{
		aliases: ["ul", "bullet", "unordered"],
		group: "Basic",
		kind: "ul",
		label: "Bulleted list",
		shortcut: "-",
		turnInto: true,
	},
	{
		aliases: ["ol", "ordered", "number"],
		group: "Basic",
		kind: "ol",
		label: "Numbered list",
		shortcut: "1.",
		turnInto: true,
	},
	{
		aliases: ["todo", "task", "checkbox", "check"],
		group: "Basic",
		kind: "todo",
		label: "To-do list",
		shortcut: "[]",
		turnInto: true,
	},
	{
		aliases: ["toggle", "collapse", "fold"],
		group: "Basic",
		kind: "toggle",
		label: "Toggle list",
		turnInto: true,
	},
	{
		aliases: ["quote", "blockquote", "citation"],
		group: "Basic",
		kind: "blockquote",
		label: "Quote",
		shortcut: ">",
		turnInto: true,
	},
	{
		aliases: ["callout", "note", "info"],
		group: "Basic",
		kind: "callout",
		label: "Callout",
		turnInto: true,
	},
	{
		aliases: ["divider", "hr", "line", "separator"],
		group: "Basic",
		kind: "hr",
		label: "Divider",
		shortcut: "---",
		turnInto: false,
	},
	{
		aliases: ["code", "snippet", "pre"],
		group: "Basic",
		kind: "code_block",
		label: "Code",
		shortcut: "```",
		turnInto: true,
	},
	{
		aliases: ["table", "grid"],
		group: "Basic",
		kind: "table",
		label: "Table",
		turnInto: false,
	},
	{
		aliases: ["image", "picture", "photo", "img"],
		group: "Media",
		kind: "img",
		label: "Image",
		turnInto: false,
	},
	{
		aliases: ["file", "pdf", "word", "excel", "video", "audio", "attachment"],
		group: "Media",
		kind: "file",
		label: "File",
		turnInto: false,
	},
	{
		aliases: ["page", "subpage", "new page"],
		group: "Pages",
		kind: "page",
		label: "Page",
		turnInto: false,
	},
	{
		aliases: ["link", "mention", "wikilink", "link to page"],
		group: "Pages",
		kind: "page_link",
		label: "Link to page",
		shortcut: "[[",
		turnInto: false,
	},
];

const WHITESPACE = /\s+/;
const normalize = (value: string): string => value.trim().toLowerCase();

/** True when the label or an alias starts with (or has a word starting with) the query. */
export function matchesQuery(
	query: string,
	entry: { aliases: readonly string[]; label: string }
): boolean {
	const q = normalize(query);
	if (!q) {
		return true;
	}
	const words = [entry.label, ...entry.aliases].map(normalize);
	return words.some(
		(word) =>
			word.startsWith(q) || word.split(WHITESPACE).some((w) => w.startsWith(q))
	);
}

/** Items that match the query (see `matchesQuery`), in catalog order. */
export function filterBlockItems(
	query: string,
	items: readonly BlockItem[] = BLOCK_ITEMS
): BlockItem[] {
	return items.filter((item) => matchesQuery(query, item));
}

/** Spec: two typed characters with no match close the menu. */
export function shouldCloseSlashMenu(query: string, matches: number): boolean {
	return matches === 0 && query.trim().length >= 2;
}

export function getBlockItem(kind: BlockKind): BlockItem {
	const item = BLOCK_ITEMS.find((entry) => entry.kind === kind);
	if (!item) {
		throw new Error(`Unknown block kind ${kind}`);
	}
	return item;
}
