import {
	type Block,
	type ContentNode,
	isTextLeaf,
	type TextLeaf,
} from "@ground/core/model/content";
import type { PhrasingContent, Text } from "mdast";
import type { SpanMark, WikiLink } from "./mdast-types";
import {
	isRawLeaf,
	MARKS,
	type Mark,
	marksOf,
	NODE,
	nodeText,
	stringAttr,
} from "./nodes";
import { isTagName, TAG } from "./tags";
import { encodeLocalPath, noteLinkTarget } from "./urls";

/** How page mentions are written: `[[Title]]` or `[Title](Title.md)`. */
export type LinkStyle = "markdown" | "wikilink";

export interface InlineWriteContext {
	/** In a table cell: line breaks become `<br>` and raw pipes are escaped. */
	cell: boolean;
	linkStyle: LinkStyle;
	/** The block holds a single `$`, which is written without an escape. */
	loneDollar: boolean;
}

type Segment =
	| { kind: "node"; marks: Set<Mark>; node: PhrasingContent }
	| { kind: "text"; marks: Set<Mark>; value: string };

const LEADING_WHITESPACE = /^\s+/;
const TRAILING_WHITESPACE = /\s+$/;
const RAW_PIPE = /(?<!\\)\|/g;
const LINE_BREAK = "\n";

/** Marks whose delimiters cannot sit next to whitespace on the inside. */
const TRIMMED: ReadonlySet<Mark> = new Set([
	"bold",
	"italic",
	"strikethrough",
	"highlight",
]);

const SPAN_MARKS: ReadonlySet<Mark> = new Set<SpanMark>([
	"highlight",
	"kbd",
	"subscript",
	"superscript",
	"underline",
]);

const textNode = (value: string, context: InlineWriteContext): Text =>
	context.loneDollar
		? { data: { groundLoneDollar: true }, type: "text", value }
		: { type: "text", value };

/** Splits `#tags` out of text so the `#` is never escaped. */
const withTags = (
	value: string,
	context: InlineWriteContext
): PhrasingContent[] => {
	const out: PhrasingContent[] = [];
	let last = 0;
	for (const match of value.matchAll(TAG)) {
		const name = match[2] ?? "";
		if (!isTagName(name)) {
			continue;
		}
		const tagAt = match.index + (match[1] ?? "").length;
		if (tagAt > last) {
			out.push(textNode(value.slice(last, tagAt), context));
		}
		out.push({ type: "tag", value: name });
		last = tagAt + 1 + name.length;
	}
	if (last < value.length) {
		out.push(textNode(value.slice(last), context));
	}
	return out;
};

const textNodes = (
	value: string,
	context: InlineWriteContext
): PhrasingContent[] => {
	if (!context.cell) {
		return withTags(value, context);
	}
	return value
		.split(LINE_BREAK)
		.flatMap((line, index): PhrasingContent[] => [
			...(index > 0 ? [{ type: "html" as const, value: "<br>" }] : []),
			...withTags(line, context),
		]);
};

const mentionNode = (
	element: Block,
	context: InlineWriteContext
): PhrasingContent => {
	const value = stringAttr(element, "value") ?? "";
	const heading = stringAttr(element, "heading");
	const alias = stringAttr(element, "alias");
	const url = stringAttr(element, "url");
	if (url !== undefined || context.linkStyle === "markdown") {
		const written = url ? noteLinkTarget(url) : undefined;
		const keepUrl =
			url !== undefined &&
			written?.target === value &&
			written.heading === heading;
		const href = keepUrl
			? url
			: `${encodeLocalPath(`${value}.md`)}${heading ? `#${encodeURIComponent(heading)}` : ""}`;
		return {
			children: [{ type: "text", value: alias ?? value }],
			type: "link",
			url: href,
		};
	}
	const link: WikiLink = { embed: false, target: value, type: "wikiLink" };
	if (heading) {
		link.heading = heading;
	}
	if (alias !== undefined) {
		link.alias = alias;
	}
	return link;
};

const leafSegments = (
	leaf: TextLeaf,
	context: InlineWriteContext
): Segment[] => {
	const marks = new Set(marksOf(leaf));
	if (leaf.text === "") {
		return [];
	}
	if (isRawLeaf(leaf)) {
		const value = context.cell ? leaf.text.replace(RAW_PIPE, "\\|") : leaf.text;
		return [{ kind: "node", marks, node: { type: "html", value } }];
	}
	if (marks.delete("code")) {
		return [
			{ kind: "node", marks, node: { type: "inlineCode", value: leaf.text } },
		];
	}
	return [{ kind: "text", marks, value: leaf.text }];
};

/** Marks every leaf of an element shares, which go around the element. */
const sharedMarks = (element: Block): Set<Mark> => {
	const leaves = element.children.filter(isTextLeaf);
	const shared = new Set<Mark>(MARKS.filter((mark) => mark !== "code"));
	for (const leaf of leaves) {
		for (const mark of shared) {
			if (leaf[mark] !== true) {
				shared.delete(mark);
			}
		}
	}
	return leaves.length > 0 ? shared : new Set();
};

const withoutMarks = (nodes: ContentNode[], marks: Set<Mark>): ContentNode[] =>
	nodes.map((node) => {
		if (!isTextLeaf(node)) {
			return { ...node, children: withoutMarks(node.children, marks) };
		}
		const leaf: TextLeaf = { ...node };
		for (const mark of marks) {
			delete leaf[mark];
		}
		return leaf;
	});

const elementSegments = (
	element: Block,
	context: InlineWriteContext
): Segment[] => {
	const marks = sharedMarks(element);
	switch (element.type) {
		case NODE.mention:
			return [{ kind: "node", marks, node: mentionNode(element, context) }];
		case NODE.date:
			return [
				{ kind: "text", marks, value: stringAttr(element, "date") ?? "" },
			];
		case NODE.inlineEquation:
			return [
				{
					kind: "node",
					marks,
					node: {
						type: "inlineMath",
						value: stringAttr(element, "texExpression") ?? "",
					},
				},
			];
		case NODE.link: {
			const title = stringAttr(element, "title");
			const children = writeInline(
				withoutMarks(element.children, marks),
				context
			);
			return [
				{
					kind: "node",
					marks,
					node: {
						children,
						title: title ?? null,
						type: "link",
						url: stringAttr(element, "url") ?? "",
					},
				},
			];
		}
		default:
			return [{ kind: "text", marks: new Set(), value: nodeText(element) }];
	}
};

const segmentsOf = (
	nodes: ContentNode[],
	context: InlineWriteContext
): Segment[] =>
	nodes.flatMap((node) =>
		isTextLeaf(node)
			? leafSegments(node, context)
			: elementSegments(node, context)
	);

const wrap = (mark: Mark, children: PhrasingContent[]): PhrasingContent => {
	if (mark === "bold") {
		return { children, type: "strong" };
	}
	if (mark === "italic") {
		return { children, type: "emphasis" };
	}
	if (mark === "strikethrough") {
		return { children, type: "delete" };
	}
	return SPAN_MARKS.has(mark)
		? { children, mark: mark as SpanMark, type: "markSpan" }
		: { children, type: "emphasis" };
};

const outerOnly = (segment: Segment, open: Set<Mark>): Set<Mark> =>
	new Set([...segment.marks].filter((mark) => open.has(mark)));

/** Moves whitespace at the edges of a run outside the mark's delimiters. */
const trimRun = (
	run: Segment[],
	open: Set<Mark>
): { inner: Segment[]; lead: Segment[]; trail: Segment[] } => {
	const inner = [...run];
	const lead: Segment[] = [];
	const trail: Segment[] = [];
	const [first] = inner;
	if (first?.kind === "text") {
		const space = LEADING_WHITESPACE.exec(first.value)?.[0] ?? "";
		if (space !== "") {
			lead.push({ kind: "text", marks: outerOnly(first, open), value: space });
			inner[0] = { ...first, value: first.value.slice(space.length) };
		}
	}
	const last = inner.at(-1);
	if (last?.kind === "text") {
		const space = TRAILING_WHITESPACE.exec(last.value)?.[0] ?? "";
		if (space !== "") {
			trail.push({ kind: "text", marks: outerOnly(last, open), value: space });
			inner[inner.length - 1] = {
				...last,
				value: last.value.slice(0, -space.length),
			};
		}
	}
	return {
		inner: inner.filter(
			(segment) => segment.kind !== "text" || segment.value !== ""
		),
		lead,
		trail,
	};
};

/** The pending mark with the longest run from `start`, and where that run ends. */
const longestRun = (
	segments: Segment[],
	start: number,
	pending: Mark[]
): { end: number; mark: Mark } => {
	let best = { end: start + 1, mark: pending[0] as Mark };
	for (const mark of pending) {
		let end = start;
		while (end < segments.length && segments[end]?.marks.has(mark)) {
			end += 1;
		}
		if (end > best.end) {
			best = { end, mark };
		}
	}
	return best;
};

const emit = (
	segment: Segment,
	context: InlineWriteContext
): PhrasingContent[] =>
	segment.kind === "node" ? [segment.node] : textNodes(segment.value, context);

/** Nests marks so each delimiter pair spans as much as possible. */
const nest = (
	segments: Segment[],
	open: Set<Mark>,
	context: InlineWriteContext
): PhrasingContent[] => {
	const out: PhrasingContent[] = [];
	let index = 0;
	while (index < segments.length) {
		const segment = segments[index] as Segment;
		const pending = MARKS.filter(
			(candidate) => segment.marks.has(candidate) && !open.has(candidate)
		);
		if (pending.length === 0) {
			out.push(...emit(segment, context));
			index += 1;
			continue;
		}
		const { end, mark } = longestRun(segments, index, pending);
		const run = segments.slice(index, end);
		const { inner, lead, trail } = TRIMMED.has(mark)
			? trimRun(run, open)
			: { inner: run, lead: [], trail: [] };
		out.push(...nest(lead, open, context));
		if (inner.length > 0) {
			out.push(wrap(mark, nest(inner, new Set([...open, mark]), context)));
		}
		out.push(...nest(trail, open, context));
		index = end;
	}
	return out;
};

/** Writes Plate inline content (leaves with marks and inline elements) as mdast phrasing. */
export const writeInline = (
	nodes: ContentNode[],
	context: InlineWriteContext
): PhrasingContent[] => nest(segmentsOf(nodes, context), new Set(), context);

/** True when a block's text holds exactly one `$` and no inline math. */
export const hasLoneDollar = (nodes: ContentNode[]): boolean => {
	let count = 0;
	const visit = (node: ContentNode): boolean => {
		if (isTextLeaf(node)) {
			count += node.text.split("$").length - 1;
			return true;
		}
		return node.type !== NODE.inlineEquation && node.children.every(visit);
	};
	return nodes.every(visit) && count === 1;
};
