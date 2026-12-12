import {
	type Block,
	type ContentNode,
	isTextLeaf,
} from "@ground/core/model/content";
import type { Image, PhrasingContent, Table, TableRow } from "mdast";
import type { WikiLink } from "./mdast-types";
import {
	isInlineContent,
	NODE,
	nodeText,
	numberAttr,
	stringAttr,
} from "./nodes";
import {
	encodeLocalPath,
	isExternalUrl,
	type MediaKind,
	mediaKind,
} from "./urls";
import {
	hasLoneDollar,
	type InlineWriteContext,
	writeInline,
} from "./write-inline";

/** Characters a `[[wikilink]]` target or alias cannot hold. */
const WIKI_UNSAFE = /[[\]|#^\n]/;
const SIZE_LIKE = /^\d+(?:x\d+)?$/;
const NEWLINES = /\n+/g;

const KIND_OF_TYPE: Readonly<Record<string, MediaKind>> = {
	[NODE.audio]: "audio",
	[NODE.file]: "file",
	[NODE.image]: "image",
	[NODE.video]: "video",
};

export const isMediaType = (type: string | undefined): boolean =>
	type !== undefined && type in KIND_OF_TYPE;

const captionOf = (block: Block): string => {
	if (block.type === NODE.file) {
		return stringAttr(block, "name") ?? "";
	}
	const { caption } = block;
	if (!Array.isArray(caption)) {
		return "";
	}
	return (caption as ContentNode[])
		.map(nodeText)
		.join(" ")
		.replace(NEWLINES, " ")
		.trim();
};

/** `300` or `300x200`, from `width` and `height`; images only. */
const sizeOf = (block: Block): string => {
	if (block.type !== NODE.image) {
		return "";
	}
	const width = numberAttr(block, "width");
	const height = numberAttr(block, "height");
	if (width === undefined) {
		return "";
	}
	const w = Math.round(width);
	return height === undefined ? `${w}` : `${w}x${Math.round(height)}`;
};

const embed = (target: string, alias: string | undefined): WikiLink => ({
	embed: true,
	target,
	type: "wikiLink",
	...(alias ? { alias } : {}),
});

/**
 * An image, video, audio or file block as Markdown: `![[cover.png]]` for a
 * workspace file (with `|caption` or `|300x200`), `![caption](url)` for a
 * URL or when the embed cannot hold the name, caption and size together.
 */
export const mediaNode = (block: Block): PhrasingContent | undefined => {
	const url = stringAttr(block, "url") ?? "";
	if (url === "") {
		return;
	}
	const caption = captionOf(block);
	const size = sizeOf(block);
	const kind = KIND_OF_TYPE[block.type ?? ""];
	const embeddable =
		!(isExternalUrl(url) || WIKI_UNSAFE.test(url)) &&
		mediaKind(url) === kind &&
		!(caption !== "" && size !== "") &&
		!WIKI_UNSAFE.test(caption) &&
		!SIZE_LIKE.test(caption);
	if (embeddable) {
		return embed(url, size || caption || undefined);
	}
	const image: Image = {
		alt: size === "" ? caption : `${caption}|${size}`,
		type: "image",
		url: isExternalUrl(url) ? url : encodeLocalPath(url),
	};
	return image;
};

/** A table cell's blocks as one line of phrasing; blocks and line breaks become `<br>`. */
const cellPhrasing = (
	cell: Block,
	context: InlineWriteContext
): PhrasingContent[] => {
	const blocks = isInlineContent(cell.children)
		? [{ children: cell.children, type: NODE.paragraph }]
		: cell.children.filter((child): child is Block => !isTextLeaf(child));
	const out: PhrasingContent[] = [];
	for (const [index, block] of blocks.entries()) {
		if (index > 0) {
			out.push({ type: "html", value: "<br>" });
		}
		out.push(
			...writeInline(block.children, {
				...context,
				cell: true,
				loneDollar: hasLoneDollar(block.children),
			})
		);
	}
	return out;
};

type Align = "left" | "right" | "center" | null;

const ALIGNS: ReadonlySet<string> = new Set(["left", "right", "center"]);

/** A column's alignment, from its header cell or the cell's first paragraph. */
const alignOf = (cell: ContentNode): Align => {
	if (isTextLeaf(cell)) {
		return null;
	}
	const [first] = cell.children;
	const value =
		stringAttr(cell, "align") ??
		(first && !isTextLeaf(first) ? stringAttr(first, "align") : undefined);
	return value && ALIGNS.has(value) ? (value as Align) : null;
};

/** A Plate table as a GFM table; the first row is the header. */
export const tableNode = (
	block: Block,
	context: InlineWriteContext
): Table | undefined => {
	const rows = block.children.filter(
		(row): row is Block => !isTextLeaf(row) && row.type === NODE.row
	);
	const [header] = rows;
	if (!header) {
		return;
	}
	const children: TableRow[] = rows.map((row) => ({
		children: row.children
			.filter((cell): cell is Block => !isTextLeaf(cell))
			.map((cell) => ({
				children: cellPhrasing(cell, context),
				type: "tableCell",
			})),
		type: "tableRow",
	}));
	return {
		align: header.children.map(alignOf),
		children,
		type: "table",
	};
};
