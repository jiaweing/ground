import type { Nodes } from "mdast";

/** The Markdown a parsed node came from, when it has a position. */
export const sourceOf = (node: Nodes, source: string): string | undefined => {
	const start = node.position?.start.offset;
	const end = node.position?.end.offset;
	return start === undefined || end === undefined
		? undefined
		: source.slice(start, end);
};

/** Blank lines between two sibling nodes in the source. */
export const blankLinesBetween = (left: Nodes, right: Nodes): number => {
	const end = left.position?.end.line;
	const start = right.position?.start.line;
	return end === undefined || start === undefined
		? 0
		: Math.max(0, start - end - 1);
};
