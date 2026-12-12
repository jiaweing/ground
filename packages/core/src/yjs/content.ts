import { slateNodesToInsertDelta, yTextToSlateElement } from "@slate-yjs/core";
import type { Node as SlateNode } from "slate";
import type { Doc } from "yjs";
import type { Block, PageValue } from "../model/content";
import type { Origin } from "../model/events";
import { getContent } from "./layout";

/** Same as slate-yjs PRESERVE_CONTENT: keep trailing newlines in text. */
const PRESERVE = { sanitize: false };

/** The page body as a Plate value. An empty doc reads as no blocks. */
export const readValue = (doc: Doc): PageValue => {
	const content = getContent(doc);
	if (content.length === 0) {
		return [];
	}
	return yTextToSlateElement(content).children as PageValue;
};

/** Above this many table cells a changed region is replaced as a whole. */
const MAX_LCS_CELLS = 4_000_000;

type BlockOp =
	| { kind: "keep" }
	| { kind: "delete" }
	| { kind: "insert"; block: Block };

/** The same value with object keys in sorted order, at every depth. */
const sortKeys = (value: unknown): unknown => {
	if (Array.isArray(value)) {
		return value.map(sortKeys);
	}
	if (value === null || typeof value !== "object") {
		return value;
	}
	const record = value as Record<string, unknown>;
	return Object.fromEntries(
		Object.keys(record)
			.sort()
			.map((key) => [key, sortKeys(record[key])])
	);
};

/**
 * Identity of a block for diffing. Key order is ignored: blocks read back
 * from Yjs list their keys in a different order than the editor writes them.
 */
const blockKey = (block: Block): string => JSON.stringify(sortKeys(block));

/** Longest common subsequence diff of two block lists by block identity. */
const diffBlocks = (
	current: string[],
	next: Block[],
	nextKeys: string[]
): BlockOp[] => {
	const n = current.length;
	const m = nextKeys.length;
	if (n * m > MAX_LCS_CELLS) {
		return [
			...current.map((): BlockOp => ({ kind: "delete" })),
			...next.map((block): BlockOp => ({ block, kind: "insert" })),
		];
	}
	const table: Uint32Array[] = Array.from(
		{ length: n + 1 },
		() => new Uint32Array(m + 1)
	);
	for (let i = n - 1; i >= 0; i -= 1) {
		const row = table[i] as Uint32Array;
		const below = table[i + 1] as Uint32Array;
		for (let j = m - 1; j >= 0; j -= 1) {
			row[j] =
				current[i] === nextKeys[j]
					? (below[j + 1] as number) + 1
					: Math.max(below[j] as number, row[j + 1] as number);
		}
	}
	const ops: BlockOp[] = [];
	let i = 0;
	let j = 0;
	while (i < n || j < m) {
		if (i < n && j < m && current[i] === nextKeys[j]) {
			ops.push({ kind: "keep" });
			i += 1;
			j += 1;
		} else if (
			j < m &&
			(i >= n ||
				((table[i] as Uint32Array)[j + 1] as number) >=
					((table[i + 1] as Uint32Array)[j] as number))
		) {
			ops.push({ block: next[j] as Block, kind: "insert" });
			j += 1;
		} else {
			ops.push({ kind: "delete" });
			i += 1;
		}
	}
	return ops;
};

/** Common prefix and suffix are skipped so the LCS table stays small. */
const trimCommon = (
	current: string[],
	next: string[]
): { prefix: number; suffix: number } => {
	let prefix = 0;
	const max = Math.min(current.length, next.length);
	while (prefix < max && current[prefix] === next[prefix]) {
		prefix += 1;
	}
	let suffix = 0;
	while (
		suffix < max - prefix &&
		current.at(-(1 + suffix)) === next.at(-(1 + suffix))
	) {
		suffix += 1;
	}
	return { prefix, suffix };
};

/**
 * Make the doc's content equal to `value` with the smallest block-level
 * change: unchanged blocks keep their Yjs items, so concurrent edits inside
 * them and remote cursors survive. Returns whether anything changed.
 */
export const replaceValue = (
	doc: Doc,
	value: PageValue,
	origin: Origin
): boolean => {
	const content = getContent(doc);
	const current = readValue(doc).map(blockKey);
	const nextKeys = value.map(blockKey);
	const { prefix, suffix } = trimCommon(current, nextKeys);
	const ops = diffBlocks(
		current.slice(prefix, current.length - suffix),
		value.slice(prefix, value.length - suffix),
		nextKeys.slice(prefix, nextKeys.length - suffix)
	);
	if (ops.every((op) => op.kind === "keep")) {
		return false;
	}
	doc.transact(() => {
		let index = prefix;
		for (const op of ops) {
			if (op.kind === "keep") {
				index += 1;
			} else if (op.kind === "delete") {
				content.delete(index, 1);
			} else {
				const delta = slateNodesToInsertDelta([op.block as SlateNode]);
				content.applyDelta(
					index === 0 ? delta : [{ retain: index }, ...delta],
					PRESERVE
				);
				index += 1;
			}
		}
	}, origin);
	return true;
};
