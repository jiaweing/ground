import { type Block, isTextLeaf } from "@ground/core/model/content";
import type {
	BlockContent,
	Code,
	Heading,
	List,
	ListItem,
	Paragraph,
	PhrasingContent,
	RootContent,
} from "mdast";
import type { Callout } from "./mdast-types";
import {
	DEFAULT_CALLOUT,
	HEADINGS,
	indentOf,
	isEmptyParagraph,
	isHeading,
	isInlineContent,
	isListItem,
	isOrderedStyle,
	isRawLeaf,
	LIST_STYLE,
	listStyleOf,
	NODE,
	nodeText,
	numberAttr,
	stringAttr,
} from "./nodes";
import {
	hasLoneDollar,
	type InlineWriteContext,
	type LinkStyle,
	writeInline,
} from "./write-inline";
import { isMediaType, mediaNode, tableNode } from "./write-media";

/**
 * Plate blocks to mdast, the inverse of `read-blocks.ts`. Blocks are flat:
 * a list item or toggle owns the blocks after it with a greater `indent`,
 * and those become its nested content. Empty paragraphs become extra blank
 * lines before the next block.
 */

export interface WriteContext {
	linkStyle: LinkStyle;
}

export interface WrittenFlow {
	/** Empty paragraphs before the first written node. */
	leading: number;
	nodes: RootContent[];
	/** Empty paragraphs after the last written node. */
	trailing: number;
}

const NEWLINES = /\n+/g;

const inlineContext = (
	children: Block["children"],
	context: WriteContext
): InlineWriteContext => ({
	cell: false,
	linkStyle: context.linkStyle,
	loneDollar: hasLoneDollar(children),
});

const phrasing = (block: Block, context: WriteContext): PhrasingContent[] =>
	writeInline(block.children, inlineContext(block.children, context));

/** The index after the blocks that `blocks[index]` owns (greater indent). */
const ownedEnd = (blocks: Block[], index: number): number => {
	const level = indentOf(blocks[index] as Block);
	let end = index + 1;
	while (end < blocks.length && indentOf(blocks[end] as Block) > level) {
		end += 1;
	}
	return end;
};

/** A container's children: child blocks, or inline content read as one paragraph. */
const childBlocks = (block: Block): Block[] =>
	isInlineContent(block.children)
		? [{ children: block.children, type: NODE.paragraph }]
		: block.children.filter((child): child is Block => !isTextLeaf(child));

const containerFlow = (block: Block, context: WriteContext): BlockContent[] =>
	writeFlow(childBlocks(block), 0, context, true).nodes as BlockContent[];

/** A paragraph of only raw Markdown is written back as it was read. */
const rawOnly = (block: Block): string | undefined => {
	const leaves = block.children.filter(
		(child) => !(isTextLeaf(child) && child.text === "")
	);
	if (leaves.length === 0 || !leaves.every(isRawLeaf)) {
		return;
	}
	return leaves.map((leaf) => (isTextLeaf(leaf) ? leaf.text : "")).join("");
};

const paragraphNodes = (block: Block, context: WriteContext): RootContent[] => {
	const raw = rawOnly(block);
	if (raw !== undefined) {
		return [{ type: "html", value: raw }];
	}
	return [{ children: phrasing(block, context), type: "paragraph" }];
};

const headingNode = (block: Block, context: WriteContext): Heading => ({
	children: phrasing(block, context),
	depth: (HEADINGS.indexOf(block.type as (typeof HEADINGS)[number]) +
		1) as Heading["depth"],
	type: "heading",
});

const codeNode = (block: Block): Code => ({
	lang: stringAttr(block, "lang") ?? null,
	meta: stringAttr(block, "meta") ?? null,
	type: "code",
	value: block.children.map(nodeText).join("\n"),
});

/** The callout's first line as written: icon, then the title source. */
const calloutTitle = (block: Block): PhrasingContent[] => {
	const title = [stringAttr(block, "icon"), stringAttr(block, "title")]
		.filter((part) => part !== undefined && part !== "")
		.join(" ")
		.replace(NEWLINES, " ");
	return title === "" ? [] : [{ type: "html", value: title }];
};

const calloutNode = (block: Block, context: WriteContext): Callout => ({
	children: containerFlow(block, context),
	fold: "",
	title: calloutTitle(block),
	type: "callout",
	variant: stringAttr(block, "variant") ?? DEFAULT_CALLOUT,
});

/**
 * A toggle is a foldable callout: its title is the toggle text, its body the
 * blocks it owns. Empty paragraphs at the end of its body cannot be quoted,
 * so they come back as blank lines after it.
 */
const toggleNode = (
	block: Block,
	owned: Block[],
	context: WriteContext
): { node: Callout; trailing: number } => {
	const body = writeFlow(owned, indentOf(block) + 1, context, true);
	return {
		node: {
			children: body.nodes as BlockContent[],
			fold: block.expanded === true ? "+" : "-",
			title: phrasing(block, context),
			type: "callout",
			variant: stringAttr(block, "variant") ?? DEFAULT_CALLOUT,
		},
		trailing: body.nodes.length === 0 ? body.leading : body.trailing,
	};
};

/** A subpage block is a paragraph holding only a link to the child page. */
const pageNode = (block: Block, context: WriteContext): Paragraph => {
	const url = stringAttr(block, "url");
	const mention: Block = {
		children: [{ text: "" }],
		type: NODE.mention,
		value: stringAttr(block, "value") ?? nodeText(block),
		...(url === undefined ? {} : { url }),
	};
	return {
		children: writeInline([mention], {
			cell: false,
			linkStyle: context.linkStyle,
			loneDollar: false,
		}),
		type: "paragraph",
	};
};

/** One block that owns nothing, as mdast flow nodes (none when it has no Markdown form). */
const blockNodes = (block: Block, context: WriteContext): RootContent[] => {
	const type = block.type ?? NODE.paragraph;
	if (isHeading(type)) {
		return [headingNode(block, context)];
	}
	if (isMediaType(type)) {
		const media = mediaNode(block);
		return media ? [{ children: [media], type: "paragraph" }] : [];
	}
	switch (type) {
		case NODE.paragraph:
			return paragraphNodes(block, context);
		case NODE.blockquote:
			return [{ children: containerFlow(block, context), type: "blockquote" }];
		case NODE.callout:
			return [calloutNode(block, context)];
		case NODE.codeBlock:
			return [codeNode(block)];
		case NODE.equation:
			return [
				{ type: "math", value: stringAttr(block, "texExpression") ?? "" },
			];
		case NODE.divider:
			return [{ type: "thematicBreak" }];
		case NODE.table: {
			const table = tableNode(block, inlineContext([], context));
			return table ? [table] : [];
		}
		case NODE.page:
			return [pageNode(block, context)];
		default:
			return isInlineContent(block.children)
				? paragraphNodes(block, context)
				: writeFlow(childBlocks(block), 0, context, true).nodes;
	}
};

const isEmptyInline = (block: Block): boolean =>
	block.children.every((child) => isTextLeaf(child) && child.text === "");

/** The first line of a list item: its text, `[ ]` for an empty to-do, nothing for an empty item. */
const itemHead = (
	block: Block,
	todo: boolean,
	context: WriteContext
): BlockContent[] => {
	if (isEmptyInline(block)) {
		const box = block.checked === true ? "[x]" : "[ ]";
		return todo
			? [{ children: [{ type: "html", value: box }], type: "paragraph" }]
			: [];
	}
	if (!todo && isHeading(block.type)) {
		return [headingNode(block, context)];
	}
	return [{ children: phrasing(block, context), type: "paragraph" }];
};

const listItemNode = (
	block: Block,
	owned: Block[],
	context: WriteContext
): ListItem => {
	const todo = listStyleOf(block) === LIST_STYLE.todo;
	const head = itemHead(block, todo, context);
	const content = writeFlow(owned, indentOf(block) + 1, context, false)
		.nodes as BlockContent[];
	const item: ListItem = {
		children: [...head, ...content],
		spread: false,
		type: "listItem",
	};
	if (todo && !isEmptyInline(block)) {
		item.checked = block.checked === true;
	}
	return item;
};

const listStart = (block: Block): number =>
	numberAttr(block, "listRestart") ??
	numberAttr(block, "listRestartPolite") ??
	numberAttr(block, "listStart") ??
	1;

/**
 * A run of list items (each with the blocks it owns) as mdast lists: bullets
 * and to-dos share a list, numbered items get their own, and `listRestart`
 * starts a new numbered list.
 */
const listNodes = (run: Block[], context: WriteContext): List[] => {
	const lists: List[] = [];
	let current: List | undefined;
	let index = 0;
	while (index < run.length) {
		const block = run[index] as Block;
		const end = ownedEnd(run, index);
		const ordered = isOrderedStyle(listStyleOf(block) ?? "");
		const restart = ordered && numberAttr(block, "listRestart") !== undefined;
		if (!current || current.ordered !== ordered || restart) {
			current = { children: [], ordered, spread: false, type: "list" };
			if (ordered) {
				current.start = listStart(block);
			}
			lists.push(current);
		}
		current.children.push(
			listItemNode(block, run.slice(index + 1, end), context)
		);
		index = end;
	}
	return lists;
};

/** The index after a run of list items and the blocks they own. */
const listRunEnd = (blocks: Block[], index: number): number => {
	let end = index;
	while (end < blocks.length && isListItem(blocks[end] as Block)) {
		end = ownedEnd(blocks, end);
	}
	return end;
};

const isToggleNode = (node: RootContent | undefined): boolean =>
	node?.type === "callout" && node.fold !== "";

/**
 * Writes a run of flat blocks whose plain blocks sit at `indent`. With
 * `gaps`, empty paragraphs become blank lines; inside list items they are
 * dropped, as blank lines there are not read back.
 */
export const writeFlow = (
	blocks: Block[],
	indent: number,
	context: WriteContext,
	gaps: boolean
): WrittenFlow => {
	const out: RootContent[] = [];
	let leading = 0;
	let blank = 0;
	let index = 0;
	while (index < blocks.length) {
		const block = blocks[index] as Block;
		if (isEmptyParagraph(block)) {
			blank += 1;
			index += 1;
			continue;
		}
		let nodes: RootContent[];
		let after = 0;
		if (isListItem(block)) {
			const end = listRunEnd(blocks, index);
			nodes = listNodes(blocks.slice(index, end), context);
			index = end;
		} else if (block.type === NODE.toggle) {
			const end = ownedEnd(blocks, index);
			const toggle = toggleNode(block, blocks.slice(index + 1, end), context);
			nodes = [toggle.node];
			after = toggle.trailing;
			index = end;
		} else {
			nodes = blockNodes(block, context);
			index += 1;
		}
		const [first] = nodes;
		if (!first) {
			blank += after;
			continue;
		}
		// A list sits one indent deeper than a top-level toggle, so the reader
		// adds an empty paragraph between them; that one is implied, not written.
		const implied =
			first.type === "list" && indent === 0 && isToggleNode(out.at(-1)) ? 1 : 0;
		const extra = Math.max(0, blank - implied);
		if (out.length === 0) {
			leading = blank;
		} else if (gaps && extra > 0) {
			first.data = { ...first.data, groundBlankLines: extra };
		}
		blank = after;
		out.push(...nodes);
	}
	return out.length === 0
		? { leading: blank, nodes: out, trailing: 0 }
		: { leading, nodes: out, trailing: blank };
};
