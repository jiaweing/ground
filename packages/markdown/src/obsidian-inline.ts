import type { Nodes, Parent, PhrasingContent, Text } from "mdast";
import type { MarkSpan, SpanMark, WikiLink } from "./mdast-types";
import { sourceOf } from "./source";

const WIKILINK = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const HIGHLIGHT_DELIMITER = "==";
const ESCAPED_PIPE = /\\\|/g;
const HTML_TAG = /^<(\/?)([a-z]+)\s*>$/i;
const ESCAPED_EQUALS = "\\=";

/** HTML tags read as marks. `<mark>` is a highlight, like `==text==`. */
const TAG_MARKS: Readonly<Record<string, SpanMark>> = {
	kbd: "kbd",
	mark: "highlight",
	sub: "subscript",
	sup: "superscript",
	u: "underline",
};

/** Nodes whose children are never scanned for Obsidian syntax. */
const OPAQUE = new Set(["link", "linkReference", "code", "inlineCode", "html"]);

/** Parents whose children are phrasing content. */
const PHRASING_PARENTS = new Set([
	"paragraph",
	"heading",
	"tableCell",
	"emphasis",
	"strong",
	"delete",
	"markSpan",
]);

/** True when `literal` appears in the source unescaped. */
const writtenLiterally = (
	literal: string,
	nodeSource: string | undefined
): boolean => {
	if (nodeSource === undefined) {
		return true;
	}
	const normalized = nodeSource.replace(ESCAPED_PIPE, "|");
	let at = normalized.indexOf(literal);
	while (at !== -1) {
		if (at === 0 || normalized[at - 1] !== "\\") {
			return true;
		}
		at = normalized.indexOf(literal, at + 1);
	}
	return false;
};

/** `target#heading|alias` inside `[[...]]`. */
export const parseWikiTarget = (inner: string, embed: boolean): WikiLink => {
	const pipeAt = inner.indexOf("|");
	const left = pipeAt === -1 ? inner : inner.slice(0, pipeAt);
	const alias = pipeAt === -1 ? undefined : inner.slice(pipeAt + 1);
	const hashAt = left.indexOf("#");
	const target = (hashAt === -1 ? left : left.slice(0, hashAt)).trim();
	const heading = hashAt === -1 ? undefined : left.slice(hashAt + 1).trim();
	const link: WikiLink = { embed, target, type: "wikiLink" };
	if (heading) {
		link.heading = heading;
	}
	if (alias !== undefined && alias !== "") {
		link.alias = alias;
	}
	return link;
};

const splitWikiLinks = (
	node: Text,
	nodeSource: string | undefined
): PhrasingContent[] => {
	const out: PhrasingContent[] = [];
	let last = 0;
	for (const match of node.value.matchAll(WIKILINK)) {
		const [literal] = match;
		const at = match.index;
		if (!writtenLiterally(literal, nodeSource)) {
			continue;
		}
		if (at > last) {
			out.push({ type: "text", value: node.value.slice(last, at) });
		}
		out.push(parseWikiTarget(match[2] ?? "", match[1] === "!"));
		last = at + literal.length;
	}
	if (last === 0) {
		return [node];
	}
	if (last < node.value.length) {
		out.push({ type: "text", value: node.value.slice(last) });
	}
	return out;
};

interface Delimiter {
	type: "delimiter";
	value: string;
}

type Piece = PhrasingContent | Delimiter;

const splitHighlightDelimiters = (
	node: Text,
	nodeSource: string | undefined
): Piece[] => {
	if (
		!node.value.includes(HIGHLIGHT_DELIMITER) ||
		nodeSource?.includes(ESCAPED_EQUALS)
	) {
		return [node];
	}
	const out: Piece[] = [];
	const parts = node.value.split(HIGHLIGHT_DELIMITER);
	for (const [index, part] of parts.entries()) {
		if (index > 0) {
			out.push({ type: "delimiter", value: HIGHLIGHT_DELIMITER });
		}
		if (part !== "") {
			out.push({ type: "text", value: part });
		}
	}
	return out;
};

/** The mark a piece opens or closes, and which of the two it does. */
const markerOf = (
	piece: Piece
): { close: boolean; mark: SpanMark; open: boolean } | undefined => {
	if (piece.type === "delimiter") {
		return { close: true, mark: "highlight", open: true };
	}
	if (piece.type !== "html") {
		return;
	}
	const match = HTML_TAG.exec(piece.value.trim());
	const mark = match ? TAG_MARKS[(match[2] ?? "").toLowerCase()] : undefined;
	if (!(match && mark)) {
		return;
	}
	const closing = match[1] === "/";
	return { close: closing, mark, open: !closing };
};

const literalOf = (piece: Piece): PhrasingContent =>
	piece.type === "delimiter" ? { type: "text", value: piece.value } : piece;

/** Pairs open and close markers and wraps what lies between them. */
const pairMarkers = (pieces: Piece[]): PhrasingContent[] => {
	const out: Piece[] = [];
	const open: { at: number; mark: SpanMark }[] = [];
	for (const piece of pieces) {
		const marker = markerOf(piece);
		const openerAt = marker
			? open.findLastIndex((entry) => entry.mark === marker.mark)
			: -1;
		const opener = open[openerAt];
		if (marker?.close && opener) {
			const inner = out.splice(opener.at + 1).map(literalOf);
			out.pop();
			const span: MarkSpan = {
				children: inner,
				mark: marker.mark,
				type: "markSpan",
			};
			out.push(span);
			open.length = openerAt;
			continue;
		}
		if (marker?.open) {
			open.push({ at: out.length, mark: marker.mark });
		}
		out.push(piece);
	}
	return out.map(literalOf);
};

const mergeTexts = (nodes: PhrasingContent[]): PhrasingContent[] => {
	const out: PhrasingContent[] = [];
	for (const node of nodes) {
		const last = out.at(-1);
		if (node.type === "text" && last?.type === "text") {
			out[out.length - 1] = { type: "text", value: last.value + node.value };
		} else {
			out.push(node);
		}
	}
	return out;
};

const transformPhrasing = (
	children: PhrasingContent[],
	source: string
): PhrasingContent[] => {
	const linked = children.flatMap((child) =>
		child.type === "text"
			? splitWikiLinks(child, sourceOf(child, source))
			: [child]
	);
	const delimited = linked.flatMap((child): Piece[] =>
		child.type === "text"
			? splitHighlightDelimiters(child, sourceOf(child, source))
			: [child]
	);
	return mergeTexts(pairMarkers(delimited));
};

/**
 * Turns Obsidian inline syntax in an mdast tree into nodes: `[[wikilinks]]`,
 * `![[embeds]]`, `==highlights==` and `<u>`, `<sub>`, `<sup>`, `<kbd>` and
 * `<mark>` pairs. Text escaped in the source (`\[\[`, `\==`) stays text.
 */
export const applyObsidianInline = (node: Nodes, source: string): void => {
	if (!("children" in node) || OPAQUE.has(node.type)) {
		return;
	}
	const parent = node as Parent;
	if (PHRASING_PARENTS.has(parent.type)) {
		parent.children = transformPhrasing(
			parent.children as PhrasingContent[],
			source
		);
	}
	for (const child of parent.children) {
		applyObsidianInline(child as Nodes, source);
	}
};
