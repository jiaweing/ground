import type { Nodes, Paragraph, Root, Text } from "mdast";
import { gfmToMarkdown } from "mdast-util-gfm";
import { mathToMarkdown } from "mdast-util-math";
import {
	type Handle,
	type Join,
	type Options,
	toMarkdown,
} from "mdast-util-to-markdown";
import type { Callout, MarkSpan, SpanMark, Tag, WikiLink } from "./mdast-types";
import { wikiLinkInner } from "./read-inline";

const ESCAPED_DOLLAR = /(?<!\\)\\\$/g;
const DOUBLE_EQUALS = /[=]=/g;
const PIPE = /\|/g;

const SPAN_DELIMITERS: Readonly<Record<SpanMark, [string, string]>> = {
	highlight: ["==", "=="],
	kbd: ["<kbd>", "</kbd>"],
	subscript: ["<sub>", "</sub>"],
	superscript: ["<sup>", "</sup>"],
	underline: ["<u>", "</u>"],
};

const quoteLine = (line: string, _index: number, blank: boolean): string =>
	`>${blank ? "" : " "}${line}`;

/** `> [!type]± title` then the body, every line quoted like a blockquote. */
const callout: Handle = (node: Callout, _parent, state, info) => {
	const exit = state.enter("callout");
	const tracker = state.createTracker(info);
	tracker.move("> ");
	tracker.shift(2);
	const titleHolder: Paragraph = { children: node.title, type: "paragraph" };
	const title = state.containerPhrasing(titleHolder, {
		...tracker.current(),
		after: "\n",
		before: " ",
	});
	const head = `[!${node.variant}]${node.fold}${title === "" ? "" : ` ${title}`}`;
	const body = state.containerFlow(node, tracker.current());
	const [first] = node.children;
	const separator = first?.type === "paragraph" ? "\n" : "\n\n";
	const value = state.indentLines(
		body === "" ? head : `${head}${separator}${body}`,
		quoteLine
	);
	exit();
	return value;
};

const writeMarkSpan: Handle = (node: MarkSpan, _parent, state, info) => {
	const [open, close] = SPAN_DELIMITERS[node.mark];
	const exit = state.enter("markSpan");
	const tracker = state.createTracker(info);
	let value = tracker.move(open);
	value += tracker.move(
		state.containerPhrasing(node, {
			after: close.charAt(0),
			before: open.at(-1) ?? "",
			...tracker.current(),
		})
	);
	value += tracker.move(close);
	exit();
	return value;
};
const markSpan: Handle = Object.assign(writeMarkSpan, {
	peek: (node: MarkSpan): string => SPAN_DELIMITERS[node.mark][0].charAt(0),
});

/** `[[target#heading|alias]]`; the pipe is escaped inside table cells. */
const writeWikiLink: Handle = (node: WikiLink, _parent, state) => {
	const inner = wikiLinkInner(node);
	const safeInner = state.stack.includes("tableCell")
		? inner.replace(PIPE, "\\|")
		: inner;
	return `${node.embed ? "!" : ""}[[${safeInner}]]`;
};
const wikiLink: Handle = Object.assign(writeWikiLink, {
	peek: (node: WikiLink): string => (node.embed ? "!" : "["),
});

const writeTag: Handle = (node: Tag) => `#${node.value}`;
const tag: Handle = Object.assign(writeTag, { peek: (): string => "#" });

/**
 * Text as mdast-util-to-markdown escapes it, with two Obsidian fixes: `==`
 * is escaped so it cannot open a highlight, and a lone `$` (the block has no
 * other) stays unescaped because it cannot open math.
 */
const text: Handle = (node: Text, parent, state, info) => {
	const siblings = parent && "children" in parent ? parent.children : [];
	const index = state.indexStack.at(-1) ?? 0;
	const value = state.safe(node.value, {
		...info,
		afterNode: siblings[index + 1],
		beforeNode: siblings[index - 1],
	});
	const highlightSafe = value.replace(DOUBLE_EQUALS, "\\==");
	return node.data?.groundLoneDollar
		? highlightSafe.replace(ESCAPED_DOLLAR, "$")
		: highlightSafe;
};

/** Empty paragraphs before a block come back as extra blank lines. */
const blankLines: Join = (_left, right) => {
	const extra = right.data?.groundBlankLines;
	return extra && extra > 0 ? extra + 1 : undefined;
};

/**
 * A quote or callout is followed by a blank line even in a tight list item,
 * where the default join would let the next block continue the quote.
 */
const afterQuote: Join = (left) =>
	left.type === "blockquote" || left.type === "callout" ? 1 : undefined;

const OPTIONS: Options = {
	bullet: "-",
	bulletOrdered: ".",
	bulletOther: "*",
	emphasis: "*",
	extensions: [gfmToMarkdown(), mathToMarkdown()],
	fence: "`",
	fences: true,
	handlers: { callout, markSpan, tag, text, wikiLink },
	incrementListMarker: true,
	join: [afterQuote, blankLines],
	listItemIndent: "one",
	resourceLink: false,
	rule: "-",
	setext: false,
	strong: "*",
};

/** Writes an mdast tree as Obsidian-flavoured Markdown. */
export const stringifyMarkdown = (tree: Root | Nodes): string =>
	toMarkdown(tree, OPTIONS);
