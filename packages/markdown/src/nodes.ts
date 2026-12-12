import {
	type Block,
	type ContentNode,
	isTextLeaf,
	type TextLeaf,
} from "@ground/core/model/content";

/**
 * The Plate node vocabulary `@ground/markdown` reads and writes, on top of the
 * value types of `@ground/core`. It uses Plate's standard keys so the editor,
 * core and plugins share one model:
 *
 * - Blocks are flat. Lists are Plate's indent list: any block with
 *   `listStyleType` (`disc`, `decimal`, `todo`), `indent` (depth, from 1),
 *   `checked` for to-dos and `listStart` past the first numbered item. Blocks
 *   inside a list item sit one indent deeper than the item.
 * - A `toggle` owns the blocks after it whose `indent` is greater than its own.
 * - `blockquote` and `callout` hold blocks. A callout has `variant` (the
 *   Obsidian callout type), an optional `title` (Markdown source) and an
 *   optional emoji `icon`.
 * - `mention` links a page by title (`value`) with optional `heading` and
 *   `alias`; the editor's "Link to page" inserts one. `page` is a subpage
 *   block (`value` is the child's title). `date` holds an ISO day in `date`.
 * - A text leaf with `raw: true` is Markdown source written back verbatim
 *   (HTML, footnotes, note embeds); a paragraph of only raw text is a raw block.
 */
export const NODE = {
	audio: "audio",
	blockquote: "blockquote",
	callout: "callout",
	cell: "td",
	codeBlock: "code_block",
	codeLine: "code_line",
	date: "date",
	divider: "hr",
	equation: "equation",
	file: "file",
	h1: "h1",
	h2: "h2",
	h3: "h3",
	h4: "h4",
	h5: "h5",
	h6: "h6",
	headerCell: "th",
	image: "img",
	inlineEquation: "inline_equation",
	link: "a",
	mention: "mention",
	page: "page",
	paragraph: "p",
	row: "tr",
	table: "table",
	toggle: "toggle",
	video: "video",
} as const;

export const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

export const LIST_STYLE = {
	bulleted: "disc",
	numbered: "decimal",
	todo: "todo",
} as const;

/** Plate list styles that are numbered in Markdown; any other style is a bullet. */
const ORDERED_STYLES: ReadonlySet<string> = new Set([
	"decimal",
	"decimal-leading-zero",
	"lower-alpha",
	"lower-latin",
	"lower-roman",
	"upper-alpha",
	"upper-latin",
	"upper-roman",
]);

export const MARKS = [
	"bold",
	"italic",
	"underline",
	"strikethrough",
	"code",
	"highlight",
	"subscript",
	"superscript",
	"kbd",
] as const;

export type Mark = (typeof MARKS)[number];

/** Default callout type, also the type a toggle is written with. */
export const DEFAULT_CALLOUT = "note";

/** Inline elements: they sit between text leaves inside a block. */
export const INLINE_TYPES: ReadonlySet<string> = new Set([
	NODE.link,
	NODE.mention,
	NODE.date,
	NODE.inlineEquation,
]);

export const text = (value: string, marks: Iterable<Mark> = []): TextLeaf => {
	const leaf: TextLeaf = { text: value };
	for (const mark of marks) {
		leaf[mark] = true;
	}
	return leaf;
};

export const emptyText = (): TextLeaf => ({ text: "" });

export const paragraph = (children: ContentNode[] = [emptyText()]): Block => ({
	children,
	type: NODE.paragraph,
});

export const marksOf = (leaf: TextLeaf): Mark[] =>
	MARKS.filter((mark) => leaf[mark] === true);

export const isRawLeaf = (node: ContentNode): boolean =>
	isTextLeaf(node) && node.raw === true;

export const isInlineElement = (node: ContentNode): node is Block =>
	!isTextLeaf(node) && INLINE_TYPES.has(node.type ?? "");

/** True when nodes are a block's inline content (leaves and inline elements), not child blocks. */
export const isInlineContent = (nodes: ContentNode[]): boolean =>
	nodes.every((node) => isTextLeaf(node) || isInlineElement(node));

export const stringAttr = (block: Block, key: string): string | undefined => {
	const value = block[key];
	return typeof value === "string" ? value : undefined;
};

export const numberAttr = (block: Block, key: string): number | undefined => {
	const value = block[key];
	return typeof value === "number" && Number.isFinite(value)
		? value
		: undefined;
};

export const indentOf = (block: Block): number =>
	numberAttr(block, "indent") ?? 0;

export const listStyleOf = (block: Block): string | undefined =>
	stringAttr(block, "listStyleType");

export const isListItem = (block: Block): boolean =>
	listStyleOf(block) !== undefined;

export const isOrderedStyle = (style: string): boolean =>
	ORDERED_STYLES.has(style);

export const isHeading = (type: string | undefined): boolean =>
	(HEADINGS as readonly (string | undefined)[]).includes(type);

/** True for a paragraph with no text and no inline elements. */
export const isEmptyParagraph = (block: Block): boolean =>
	(block.type ?? NODE.paragraph) === NODE.paragraph &&
	!isListItem(block) &&
	block.children.every((child) => isTextLeaf(child) && child.text === "");

/** Plain text of a node; mentions show their label and dates their day. */
export const nodeText = (node: ContentNode): string => {
	if (isTextLeaf(node)) {
		return node.text;
	}
	if (node.type === NODE.mention || node.type === NODE.page) {
		return stringAttr(node, "alias") ?? stringAttr(node, "value") ?? "";
	}
	if (node.type === NODE.date) {
		return stringAttr(node, "date") ?? "";
	}
	return node.children.map(nodeText).join("");
};

/** Removes block ids and other keys Markdown does not hold, for comparisons. */
export const withoutIds = <T extends ContentNode>(node: T): T => {
	if (isTextLeaf(node)) {
		return node;
	}
	const { id: _id, ...rest } = node;
	return { ...rest, children: node.children.map(withoutIds) } as T;
};
