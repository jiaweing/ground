import type {
	Blockquote,
	Nodes,
	Paragraph,
	Parent,
	PhrasingContent,
	RootContent,
} from "mdast";
import type { Callout } from "./mdast-types";
import { sourceOf } from "./source";

/** `[!type]` with an optional fold sign, at the start of a callout. */
const CALLOUT_HEAD = /^\[!([^\]\s]+)\]([+-]?)[ \t]*/;
const LEADING_SPACE = /^[ \t]+/;
const TRAILING_SPACE = /[ \t]+$/;

interface SplitPhrasing {
	body: PhrasingContent[];
	/** False when the first line break sits inside a nested node. */
	clean: boolean;
	title: PhrasingContent[];
}

/** Splits phrasing at its first top-level line break: title, then body. */
const splitFirstLine = (nodes: PhrasingContent[]): SplitPhrasing => {
	const title: PhrasingContent[] = [];
	for (const [index, node] of nodes.entries()) {
		if (node.type === "break") {
			return { body: nodes.slice(index + 1), clean: true, title };
		}
		if (node.type === "text" && node.value.includes("\n")) {
			const at = node.value.indexOf("\n");
			const before = node.value.slice(0, at);
			const after = node.value.slice(at + 1);
			if (before !== "") {
				title.push({ type: "text", value: before });
			}
			const rest = nodes.slice(index + 1);
			const body: PhrasingContent[] =
				after === "" ? rest : [{ type: "text", value: after }, ...rest];
			return { body, clean: true, title };
		}
		title.push(node);
	}
	const multiline = nodes.some(
		(node) =>
			node.position !== undefined &&
			node.position.start.line !== node.position.end.line
	);
	return { body: [], clean: !multiline, title };
};

const trimEdges = (nodes: PhrasingContent[]): PhrasingContent[] => {
	const out = [...nodes];
	const [first] = out;
	if (first?.type === "text") {
		out[0] = { type: "text", value: first.value.replace(LEADING_SPACE, "") };
	}
	const last = out.at(-1);
	if (last?.type === "text") {
		out[out.length - 1] = {
			type: "text",
			value: last.value.replace(TRAILING_SPACE, ""),
		};
	}
	return out.filter((node) => node.type !== "text" || node.value !== "");
};

/** The body paragraph that follows the title line, positioned on its own lines. */
const bodyParagraph = (
	head: Paragraph,
	body: PhrasingContent[],
	headSource: string | undefined
): Paragraph | undefined => {
	const children = trimEdges(body);
	if (children.length === 0) {
		return;
	}
	const paragraph: Paragraph = { children, type: "paragraph" };
	const start = head.position?.start;
	const end = head.position?.end;
	const newlineAt = headSource?.indexOf("\n") ?? -1;
	if (start && end && start.offset !== undefined && newlineAt !== -1) {
		paragraph.position = {
			end,
			start: {
				column: 1,
				line: start.line + 1,
				offset: start.offset + newlineAt + 1,
			},
		};
	}
	return paragraph;
};

/** The title as written: the rest of the first line, or every line when the break is nested. */
const titleSourceOf = (
	headSource: string | undefined,
	headLength: number,
	clean: boolean
): string | undefined => {
	if (headSource === undefined) {
		return;
	}
	const rest = headSource.slice(headLength);
	const line = clean ? (rest.split("\n")[0] ?? "") : rest.replaceAll("\n", " ");
	return line.trim();
};

const toCallout = (quote: Blockquote, source: string): Callout | undefined => {
	const [head, ...rest] = quote.children;
	if (head?.type !== "paragraph") {
		return;
	}
	const [first] = head.children;
	const headSource = sourceOf(head, source);
	if (
		first?.type !== "text" ||
		(headSource !== undefined && !headSource.startsWith("[!"))
	) {
		return;
	}
	const match = CALLOUT_HEAD.exec(first.value);
	if (!match) {
		return;
	}
	const remainder = first.value.slice(match[0].length);
	const phrasing: PhrasingContent[] = [
		...(remainder === "" ? [] : [{ type: "text" as const, value: remainder }]),
		...head.children.slice(1),
	];
	const split = splitFirstLine(phrasing);
	const title = trimEdges(split.title);
	const body = split.clean
		? bodyParagraph(head, split.body, headSource)
		: undefined;
	const callout: Callout = {
		children: body ? [body, ...rest] : rest,
		fold: (match[2] ?? "") as Callout["fold"],
		position: quote.position,
		title,
		type: "callout",
		variant: (match[1] ?? "").toLowerCase(),
	};
	const titleSource = titleSourceOf(headSource, match[0].length, split.clean);
	if (titleSource !== undefined) {
		callout.titleSource = titleSource;
	}
	return callout;
};

/**
 * Turns blockquotes that start with `[!type]` into callout nodes, in place:
 * `> [!tip]- Title` gives variant `tip`, fold `-` and the title, and the
 * quote's other lines become the callout's children. `\[!tip]` stays a quote.
 */
export const applyCallouts = (node: Nodes, source: string): void => {
	if (!("children" in node)) {
		return;
	}
	const parent = node as Parent;
	parent.children = parent.children.map((child) => {
		if (child.type !== "blockquote") {
			return child;
		}
		return (toCallout(child, source) ?? child) as RootContent;
	});
	for (const child of parent.children) {
		applyCallouts(child as Nodes, source);
	}
};
