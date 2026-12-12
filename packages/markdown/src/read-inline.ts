import {
	type Block,
	type ContentNode,
	isTextLeaf,
	type TextLeaf,
} from "@ground/core/model/content";
import type { PhrasingContent } from "mdast";
import type { WikiLink } from "./mdast-types";
import { MARKS, type Mark, NODE, text } from "./nodes";
import { sourceOf } from "./source";
import { isNoteLink, noteLinkTarget } from "./urls";

const ISO_DATE =
	/(?<![\p{L}\p{N}_-])(\d{4})-(\d{2})-(\d{2})(?![\p{L}\p{N}_-])/gu;
const LINE_BREAK_TAG = /^<br\s*\/?>$/i;

export interface InlineContext {
	/** In a table cell, where `<br>` is a line break inside the cell. */
	cell: boolean;
	/** Inside a link label: no dates or nested links. */
	link: boolean;
	marks: readonly Mark[];
	source: string;
}

const isValidDay = (year: number, month: number, day: number): boolean => {
	if (month < 1 || month > 12 || day < 1) {
		return false;
	}
	return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
};

/** A void inline element whose one empty leaf carries the surrounding marks. */
const voidInline = (
	type: string,
	attrs: Record<string, unknown>,
	marks: readonly Mark[]
): Block => ({ ...attrs, children: [text("", marks)], type });

/** Splits plain ISO days (`2026-12-10`) out of text as date elements. */
const splitDates = (value: string, context: InlineContext): ContentNode[] => {
	if (context.link || context.marks.includes("code")) {
		return [text(value, context.marks)];
	}
	const out: ContentNode[] = [];
	let last = 0;
	for (const match of value.matchAll(ISO_DATE)) {
		const valid = isValidDay(
			Number(match[1]),
			Number(match[2]),
			Number(match[3])
		);
		if (!valid) {
			continue;
		}
		if (match.index > last) {
			out.push(text(value.slice(last, match.index), context.marks));
		}
		out.push(voidInline(NODE.date, { date: match[0] }, context.marks));
		last = match.index + match[0].length;
	}
	if (last < value.length || out.length === 0) {
		out.push(text(value.slice(last), context.marks));
	}
	return out;
};

const rawLeaf = (value: string, marks: readonly Mark[]): TextLeaf => ({
	...text(value, marks),
	raw: true,
});

/** `target#heading|alias` as written inside `[[...]]`. */
export const wikiLinkInner = (link: WikiLink): string =>
	`${link.target}${link.heading ? `#${link.heading}` : ""}${link.alias ? `|${link.alias}` : ""}`;

export const wikiLinkSource = (link: WikiLink): string =>
	`${link.embed ? "!" : ""}[[${wikiLinkInner(link)}]]`;

const mentionAttrs = (
	value: string,
	heading: string | undefined,
	alias: string | undefined
): Record<string, unknown> => ({
	...(alias === undefined ? {} : { alias }),
	...(heading ? { heading } : {}),
	value,
});

const readWikiLink = (link: WikiLink, context: InlineContext): ContentNode =>
	link.embed
		? rawLeaf(wikiLinkSource(link), context.marks)
		: voidInline(
				NODE.mention,
				mentionAttrs(link.target, link.heading, link.alias),
				context.marks
			);

const plainText = (nodes: PhrasingContent[]): string =>
	nodes
		.map((node) => {
			if ("value" in node && typeof node.value === "string") {
				return node.value;
			}
			if (node.type === "wikiLink") {
				return node.alias ?? node.target;
			}
			return "children" in node ? plainText(node.children) : "";
		})
		.join("");

const readLink = (
	node: Extract<PhrasingContent, { type: "link" }>,
	context: InlineContext
): ContentNode[] => {
	if (!context.link && isNoteLink(node.url)) {
		const { heading, target } = noteLinkTarget(node.url);
		const label = plainText(node.children);
		const alias = label === target || label === "" ? undefined : label;
		return [
			voidInline(
				NODE.mention,
				{ ...mentionAttrs(target, heading, alias), url: node.url },
				context.marks
			),
		];
	}
	const children = readPhrasing(node.children, { ...context, link: true });
	return [
		{
			children: children.length > 0 ? children : [text("", context.marks)],
			type: NODE.link,
			url: node.url,
			...(node.title ? { title: node.title } : {}),
		},
	];
};

const withMark = (context: InlineContext, mark: Mark): InlineContext =>
	context.marks.includes(mark)
		? context
		: { ...context, marks: [...context.marks, mark] };

const rawSource = (node: PhrasingContent, context: InlineContext): TextLeaf =>
	rawLeaf(
		sourceOf(node, context.source) ?? ("value" in node ? node.value : ""),
		context.marks
	);

const readNode = (
	node: PhrasingContent,
	context: InlineContext
): ContentNode[] => {
	switch (node.type) {
		case "text":
			return splitDates(node.value, context);
		case "emphasis":
			return readPhrasing(node.children, withMark(context, "italic"));
		case "strong":
			return readPhrasing(node.children, withMark(context, "bold"));
		case "delete":
			return readPhrasing(node.children, withMark(context, "strikethrough"));
		case "markSpan":
			return readPhrasing(node.children, withMark(context, node.mark));
		case "inlineCode":
			return [text(node.value, withMark(context, "code").marks)];
		case "break":
			return [text("\n", context.marks)];
		case "inlineMath":
			return [
				voidInline(
					NODE.inlineEquation,
					{ texExpression: node.value },
					context.marks
				),
			];
		case "wikiLink":
			return [readWikiLink(node, context)];
		case "link":
			return readLink(node, context);
		case "html":
			return context.cell && LINE_BREAK_TAG.test(node.value.trim())
				? [text("\n", context.marks)]
				: [rawLeaf(node.value, context.marks)];
		case "tag":
			return [text(`#${node.value}`, context.marks)];
		default:
			return [rawSource(node, context)];
	}
};

export const readPhrasing = (
	nodes: PhrasingContent[],
	context: InlineContext
): ContentNode[] => nodes.flatMap((node) => readNode(node, context));

const sameLeafKind = (left: TextLeaf, right: TextLeaf): boolean =>
	left.raw === right.raw &&
	MARKS.every((mark) => (left[mark] === true) === (right[mark] === true));

/**
 * Slate's shape for inline content: adjacent leaves with the same marks are
 * merged, empty leaves dropped, and every inline element has a text leaf on
 * each side.
 */
export const normalizeInline = (nodes: ContentNode[]): ContentNode[] => {
	const merged: ContentNode[] = [];
	for (const node of nodes) {
		const last = merged.at(-1);
		if (!isTextLeaf(node)) {
			merged.push(node);
		} else if (last && isTextLeaf(last) && sameLeafKind(last, node)) {
			merged[merged.length - 1] = { ...last, text: last.text + node.text };
		} else if (node.text !== "") {
			merged.push(node);
		}
	}
	const out: ContentNode[] = [];
	for (const node of merged) {
		const last = out.at(-1);
		if (!(isTextLeaf(node) || (last && isTextLeaf(last)))) {
			out.push(text(""));
		}
		out.push(node);
	}
	const end = out.at(-1);
	if (!(end && isTextLeaf(end))) {
		out.push(text(""));
	}
	return out;
};
