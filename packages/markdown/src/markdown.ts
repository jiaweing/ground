import type { PageValue } from "@ground/core/model/content";
import type { MarkdownCodec } from "@ground/core/store/types";
import type { Root } from "mdast";
import { paragraph } from "./nodes";
import { parseMarkdown } from "./parse";
import { type ReadOptions, readRoot } from "./read-blocks";
import { stringifyMarkdown } from "./stringify";
import { writeFlow } from "./write-blocks";
import type { LinkStyle } from "./write-inline";

export type { ReadOptions } from "./read-blocks";
export type { LinkStyle } from "./write-inline";

export interface WriteOptions {
	/** How page mentions are written; `wikilink` (the default) is what Obsidian writes. */
	linkStyle?: LinkStyle;
}

const NEWLINE = "\n";

const newlinesIn = (value: string): number => value.split(NEWLINE).length - 1;

const emptyParagraphs = (count: number): PageValue =>
	Array.from({ length: count }, () => paragraph());

/**
 * Reads a Markdown body (no front matter) as a Plate value. Blank lines
 * before the first block and past the final newline become empty
 * paragraphs, so `valueToMarkdown` gives the same text back.
 */
export const markdownToValue = (
	markdown: string,
	options: ReadOptions = {}
): PageValue => {
	const { source, tree } = parseMarkdown(markdown);
	const [first] = tree.children;
	const last = tree.children.at(-1);
	if (!(first && last)) {
		return emptyParagraphs(Math.max(1, newlinesIn(source)));
	}
	const leading = (first.position?.start.line ?? 1) - 1;
	const after = source.slice(last.position?.end.offset ?? source.length);
	const trailing = Math.max(0, newlinesIn(after) - 1);
	return [
		...emptyParagraphs(leading),
		...readRoot(tree.children, source, options),
		...emptyParagraphs(trailing),
	];
};

/** Writes a Plate value as a Markdown body (no front matter). */
export const valueToMarkdown = (
	value: PageValue,
	options: WriteOptions = {}
): string => {
	const flow = writeFlow(
		value,
		0,
		{ linkStyle: options.linkStyle ?? "wikilink" },
		true
	);
	if (flow.nodes.length === 0) {
		return flow.leading > 1 ? NEWLINE.repeat(flow.leading) : "";
	}
	const root: Root = { children: flow.nodes, type: "root" };
	const body = stringifyMarkdown(root);
	return `${NEWLINE.repeat(flow.leading)}${body}${NEWLINE.repeat(flow.trailing)}`;
};

/** The codec `@ground/core` uses to mirror page bodies to files. */
export const createMarkdownCodec = (
	options: ReadOptions & WriteOptions = {}
): MarkdownCodec => ({
	parse: (markdown) => markdownToValue(markdown, options),
	serialize: (value) => valueToMarkdown(value, options),
});
