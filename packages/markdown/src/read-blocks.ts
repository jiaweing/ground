import type { Block, ContentNode } from "@ground/core/model/content";
import type {
	Code,
	Image,
	List,
	ListItem,
	Paragraph,
	PhrasingContent,
	RootContent,
	Table,
} from "mdast";
import type { Callout, WikiLink } from "./mdast-types";
import {
	DEFAULT_CALLOUT,
	emptyText,
	LIST_STYLE,
	NODE,
	paragraph,
	text,
} from "./nodes";
import {
	type InlineContext,
	normalizeInline,
	readPhrasing,
	wikiLinkSource,
} from "./read-inline";
import { blankLinesBetween, sourceOf } from "./source";
import {
	decodeLocalPath,
	isExternalUrl,
	isNoteLink,
	mediaKind,
	noteLinkTarget,
} from "./urls";

export interface ReadOptions {
	/**
	 * True when `title` is a child page of the note being read. A paragraph
	 * holding only `[[title]]` is then a subpage block instead of a link.
	 */
	isChildPage?: (title: string) => boolean;
}

interface FlowContext {
	/** Blank lines between blocks become empty paragraphs. */
	gaps: boolean;
	/** Indent of plain blocks in this flow. */
	indent: number;
	options: ReadOptions;
	source: string;
}

const SIZE = /^(\d+)(?:x(\d+))?$/;
const SIZED_ALT = /^(.*?)\|(\d+)(?:x(\d+))?$/;
const TASK_TEXT = /^\[([ xX])\]$/;
const WHITESPACE = /^\s*$/;
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const inlineContext = (context: FlowContext, cell = false): InlineContext => ({
	cell,
	link: false,
	marks: [],
	source: context.source,
});

const inline = (
	nodes: PhrasingContent[],
	context: FlowContext,
	cell = false
): ContentNode[] =>
	normalizeInline(readPhrasing(nodes, inlineContext(context, cell)));

const withIndent = (block: Block, indent: number): Block =>
	indent > 0 ? { ...block, indent } : block;

const rawBlock = (value: string): Block =>
	paragraph([{ raw: true, text: value }]);

const voidBlock = (type: string, attrs: Record<string, unknown>): Block => ({
	...attrs,
	children: [emptyText()],
	type,
});

const sizeAttrs = (
	width: string | undefined,
	height: string | undefined
): Record<string, number> => ({
	...(height ? { height: Number(height) } : {}),
	...(width ? { width: Number(width) } : {}),
});

/** An image, video, audio or file block for a local or external url. */
const mediaBlock = (
	url: string,
	label: string | undefined,
	size: Record<string, number>
): Block => {
	const kind = mediaKind(url);
	const caption = label ? { caption: [{ text: label }] } : {};
	if (kind === "video" || kind === "audio") {
		return voidBlock(kind, { ...caption, url });
	}
	if (kind === "file") {
		return voidBlock(NODE.file, { ...(label ? { name: label } : {}), url });
	}
	return voidBlock(NODE.image, { ...caption, ...size, url });
};

const embedBlock = (link: WikiLink): Block | undefined => {
	if (!link.embed || mediaKind(link.target) === "note" || link.heading) {
		return;
	}
	const size = link.alias ? SIZE.exec(link.alias) : null;
	return size
		? mediaBlock(link.target, undefined, sizeAttrs(size[1], size[2]))
		: mediaBlock(link.target, link.alias, {});
};

const imageBlock = (image: Image): Block => {
	const url = isExternalUrl(image.url) ? image.url : decodeLocalPath(image.url);
	const alt = image.alt ?? "";
	const sized = SIZED_ALT.exec(alt);
	const label = sized ? sized[1] : alt;
	const size = sized ? sizeAttrs(sized[2], sized[3]) : {};
	const block = mediaBlock(url, label || undefined, size);
	return mediaKind(url) === "note" ? { ...block, type: NODE.image } : block;
};

const isBlank = (node: PhrasingContent): boolean =>
	node.type === "break" ||
	(node.type === "text" && WHITESPACE.test(node.value));

const mediaItem = (item: PhrasingContent): Block | undefined => {
	if (item.type === "image") {
		return imageBlock(item);
	}
	return item.type === "wikiLink" ? embedBlock(item) : undefined;
};

/** A paragraph of only embeds and images: one media block each. */
const mediaBlocks = (node: Paragraph): Block[] | undefined => {
	const items = node.children.filter((child) => !isBlank(child));
	if (items.length === 0) {
		return;
	}
	const blocks: Block[] = [];
	for (const item of items) {
		const block = mediaItem(item);
		if (!block) {
			return;
		}
		blocks.push(block);
	}
	return blocks;
};

/** The page a lone link points at: `[[Title]]`, or `[Title](Title.md)` labelled with its title. */
const linkedPage = (
	item: PhrasingContent
): { url?: string; value: string } | undefined => {
	if (item.type === "wikiLink") {
		return item.embed || item.heading || item.alias !== undefined
			? undefined
			: { value: item.target };
	}
	if (item.type !== "link" || !isNoteLink(item.url)) {
		return;
	}
	const { heading, target } = noteLinkTarget(item.url);
	const [label] = item.children;
	const labelled =
		item.children.length === 1 &&
		label?.type === "text" &&
		label.value === target;
	return labelled && heading === undefined
		? { url: item.url, value: target }
		: undefined;
};

/** A paragraph holding only a link to a child page is a subpage block. */
const pageBlock = (
	node: Paragraph,
	options: ReadOptions
): Block | undefined => {
	const items = node.children.filter((child) => !isBlank(child));
	const [item] = items;
	const page = items.length === 1 && item ? linkedPage(item) : undefined;
	if (!(page && options.isChildPage?.(page.value))) {
		return;
	}
	return voidBlock(NODE.page, page);
};

const readParagraph = (node: Paragraph, context: FlowContext): Block[] => {
	const media = mediaBlocks(node);
	if (media) {
		return media;
	}
	const page = pageBlock(node, context.options);
	if (page) {
		return [page];
	}
	return [{ children: inline(node.children, context), type: NODE.paragraph }];
};

const readCode = (node: Code): Block => ({
	children: node.value.split("\n").map((line) => ({
		children: [text(line)],
		type: NODE.codeLine,
	})),
	type: NODE.codeBlock,
	...(node.lang ? { lang: node.lang } : {}),
	...(node.meta ? { meta: node.meta } : {}),
});

const readTable = (node: Table, context: FlowContext): Block => {
	const align = node.align ?? [];
	return {
		children: node.children.map((row, rowIndex) => ({
			children: row.children.map((cell, cellIndex) => {
				const cellAlign = align[cellIndex];
				return {
					children: [
						{
							children: inline(cell.children, context, true),
							type: NODE.paragraph,
							...(cellAlign ? { align: cellAlign } : {}),
						},
					],
					type: rowIndex === 0 ? NODE.headerCell : NODE.cell,
				};
			}),
			type: NODE.row,
		})),
		type: NODE.table,
	};
};

/** A container's blocks; an empty container still holds one paragraph. */
const container = (nodes: RootContent[], context: FlowContext): Block[] => {
	const blocks = readFlow(nodes, { ...context, gaps: true, indent: 0 });
	return blocks.length > 0 ? blocks : [paragraph()];
};

const iconAndTitle = (title: string): { icon?: string; title?: string } => {
	const first = GRAPHEMES.segment(title)[Symbol.iterator]().next().value;
	const grapheme = first?.segment ?? "";
	const rest = title.slice(grapheme.length);
	if (
		grapheme !== "" &&
		PICTOGRAPHIC.test(grapheme) &&
		(rest === "" || rest.startsWith(" "))
	) {
		const trimmed = rest.trim();
		return trimmed === ""
			? { icon: grapheme }
			: { icon: grapheme, title: trimmed };
	}
	return title === "" ? {} : { title };
};

const readCallout = (node: Callout, context: FlowContext): Block[] => {
	if (node.fold === "") {
		return [
			withIndent(
				{
					...iconAndTitle(node.titleSource ?? ""),
					children: container(node.children, context),
					type: NODE.callout,
					variant: node.variant,
				},
				context.indent
			),
		];
	}
	const toggle = withIndent(
		{
			children: inline(node.title, context),
			type: NODE.toggle,
			...(node.fold === "+" ? { expanded: true } : {}),
			...(node.variant === DEFAULT_CALLOUT ? {} : { variant: node.variant }),
		},
		context.indent
	);
	const content = readFlow(node.children, {
		...context,
		gaps: true,
		indent: context.indent + 1,
	});
	return [toggle, ...content];
};

/** `- [ ]` with nothing after it, which GFM reads as the text `[ ]`. */
const bareTask = (item: ListItem): boolean | undefined => {
	const [head] = item.children;
	const only = head?.type === "paragraph" ? head.children : [];
	const [leaf] = only;
	if (only.length !== 1 || leaf?.type !== "text") {
		return;
	}
	const match = TASK_TEXT.exec(leaf.value);
	return match ? match[1] !== " " : undefined;
};

const listAttrs = (
	list: List,
	item: ListItem,
	index: number,
	restart: boolean
): Record<string, unknown> => {
	const checked =
		typeof item.checked === "boolean" ? item.checked : bareTask(item);
	if (checked !== undefined) {
		return { checked, listStyleType: LIST_STYLE.todo };
	}
	if (!list.ordered) {
		return { listStyleType: LIST_STYLE.bulleted };
	}
	const start = list.start ?? 1;
	const number = start + index;
	const attrs: Record<string, unknown> = { listStyleType: LIST_STYLE.numbered };
	if (index > 0 || start !== 1 || restart) {
		attrs.listStart = number;
	}
	if (index === 0 && restart) {
		attrs.listRestart = number;
	} else if (index === 0 && start !== 1) {
		attrs.listRestartPolite = number;
	}
	return attrs;
};

const readList = (
	list: List,
	context: FlowContext,
	restart: boolean
): Block[] => {
	const level = Math.max(context.indent, 1);
	const out: Block[] = [];
	for (const [index, item] of list.children.entries()) {
		const attrs = { ...listAttrs(list, item, index, restart), indent: level };
		const [head, ...rest] = item.children;
		const bare =
			typeof item.checked !== "boolean" && bareTask(item) !== undefined;
		const inlineHead =
			!bare && (head?.type === "paragraph" || head?.type === "heading");
		const headBlock: Block = inlineHead
			? {
					children: inline(head.children, context),
					type: head.type === "heading" ? `h${head.depth}` : NODE.paragraph,
				}
			: paragraph();
		out.push({ ...headBlock, ...attrs });
		const content = inlineHead || bare ? rest : item.children;
		out.push(
			...readFlow(content, { ...context, gaps: false, indent: level + 1 })
		);
	}
	return out;
};

/**
 * A numbered list right after another one (Markdown needs a different
 * delimiter to split them) restarts its numbering. With blank lines between,
 * the empty paragraphs read from them already break the list.
 */
const restartsList = (
	list: List,
	previous: RootContent | undefined,
	context: FlowContext
): boolean =>
	list.ordered === true &&
	previous?.type === "list" &&
	previous.ordered === true &&
	!(context.gaps && blankLinesBetween(previous, list) > 1);

const isToggle = (node: RootContent | undefined): boolean =>
	node?.type === "callout" && node.fold !== "";

/**
 * Empty paragraphs before `node`, one per blank line past the first. A list
 * after a top-level toggle also gets one, since its items sit at indent 1
 * and would otherwise read as the toggle's content.
 */
const gapBefore = (
	previous: RootContent,
	node: RootContent,
	context: FlowContext
): number => {
	const extra = context.gaps ? blankLinesBetween(previous, node) - 1 : 0;
	const separator =
		context.indent === 0 && node.type === "list" && isToggle(previous) ? 1 : 0;
	return Math.max(0, extra) + separator;
};

const readNode = (
	node: RootContent,
	context: FlowContext,
	previous: RootContent | undefined
): Block[] => {
	const at = (block: Block): Block[] => [withIndent(block, context.indent)];
	switch (node.type) {
		case "paragraph":
			return readParagraph(node, context).map((block) =>
				withIndent(block, context.indent)
			);
		case "heading":
			return at({
				children: inline(node.children, context),
				type: `h${node.depth}`,
			});
		case "thematicBreak":
			return at(voidBlock(NODE.divider, {}));
		case "blockquote":
			return at({
				children: container(node.children, context),
				type: NODE.blockquote,
			});
		case "callout":
			return readCallout(node, context);
		case "list":
			return readList(node, context, restartsList(node, previous, context));
		case "code":
			return at(readCode(node));
		case "math":
			return at(voidBlock(NODE.equation, { texExpression: node.value }));
		case "table":
			return at(readTable(node, context));
		case "html":
			return at(rawBlock(node.value));
		case "wikiLink":
			return at(rawBlock(wikiLinkSource(node)));
		default:
			return at(rawBlock(sourceOf(node, context.source) ?? ""));
	}
};

/** Reads a run of mdast flow nodes as flat Plate blocks. */
export const readFlow = (
	nodes: RootContent[],
	context: FlowContext
): Block[] => {
	const out: Block[] = [];
	let previous: RootContent | undefined;
	for (const node of nodes) {
		const gap = previous ? gapBefore(previous, node, context) : 0;
		for (let count = 0; count < gap; count += 1) {
			out.push(withIndent(paragraph(), context.indent));
		}
		out.push(...readNode(node, context, previous));
		previous = node;
	}
	return out;
};

/** Reads a parsed Markdown body as a Plate value. */
export const readRoot = (
	nodes: RootContent[],
	source: string,
	options: ReadOptions
): Block[] => readFlow(nodes, { gaps: true, indent: 0, options, source });
