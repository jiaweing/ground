import type { Nodes, Parent, PhrasingContent, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { mathFromMarkdown } from "mdast-util-math";
import { gfm } from "micromark-extension-gfm";
import { math } from "micromark-extension-math";
import { applyCallouts } from "./callouts";
import { applyObsidianInline } from "./obsidian-inline";
import { sourceOf } from "./source";

const LINE_ENDINGS = /\r\n?/g;
const EDGE_WHITESPACE = /^\s|\s$/;

export interface ParsedMarkdown {
	/** The Markdown with `\n` line endings, which node positions point into. */
	source: string;
	tree: Root;
}

/**
 * `$5 and $6` is text in Obsidian, which wants no space inside `$...$`;
 * micromark reads it as math, so such spans go back to text.
 */
const revertLooseDollars = (node: Nodes, source: string): void => {
	if (!("children" in node)) {
		return;
	}
	const parent = node as Parent;
	parent.children = parent.children.map((child) => {
		if (
			child.type !== "inlineMath" ||
			!(child.value === "" || EDGE_WHITESPACE.test(child.value))
		) {
			return child;
		}
		const value = sourceOf(child, source) ?? `$${child.value}$`;
		return { type: "text", value } satisfies PhrasingContent;
	});
	for (const child of parent.children) {
		revertLooseDollars(child as Nodes, source);
	}
};

/** Parses Obsidian-flavoured Markdown (CommonMark, GFM, math, wikilinks, callouts) to mdast. */
export const parseMarkdown = (markdown: string): ParsedMarkdown => {
	const source = markdown.replace(LINE_ENDINGS, "\n");
	const tree = fromMarkdown(source, {
		extensions: [gfm(), math()],
		mdastExtensions: [gfmFromMarkdown(), mathFromMarkdown()],
	});
	revertLooseDollars(tree, source);
	applyObsidianInline(tree, source);
	applyCallouts(tree, source);
	return { source, tree };
};
