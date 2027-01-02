import { slateNodesToInsertDelta, yTextToSlateElement } from "@slate-yjs/core";
import type { Node as SlateNode } from "slate";
import type { Doc, XmlText } from "yjs";
import {
	type Block,
	type ContentNode,
	isTextLeaf,
	type PageValue,
	valueToPlainText,
} from "../model/content";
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
/** Words, runs of spaces, and every other character on its own (never half an emoji). */
const PIECES = /\s+|[\p{L}\p{M}\p{N}_]+|./gsu;
const WORDS = /[\p{L}\p{M}\p{N}_]+/gu;
/** How many removed blocks are compared with an added one, to find what it was before. */
const PAIR_WINDOW = 8;
/** Blocks that share at least this much of their words are one block that was edited. */
const SAME_BLOCK = 0.5;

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

const stableJson = (value: unknown): string => JSON.stringify(sortKeys(value));

/** Empty text beside other nodes is the editor's padding; Yjs does not store it. */
const withoutPadding = (node: ContentNode): ContentNode =>
	isTextLeaf(node)
		? node
		: {
				...node,
				children: node.children
					.filter((child) => !(isTextLeaf(child) && child.text === ""))
					.map(withoutPadding),
			};

/**
 * Identity of a block for diffing. Key order is ignored: blocks read back
 * from Yjs list their keys in a different order than the editor writes them.
 */
const blockKey = (block: Block): string => stableJson(withoutPadding(block));

/** Whether two page bodies hold the same blocks, whatever the order of their keys. */
export const sameValue = (left: PageValue, right: PageValue): boolean =>
	left.length === right.length &&
	left.every((block, index) => {
		const other = right[index];
		return other !== undefined && blockKey(block) === blockKey(other);
	});

type Marks = Record<string, unknown>;

/** A word with its marks, or a nested element: what a diff keeps, removes or adds as one. */
interface Piece {
	/** The element as a Plate block; absent on a word. */
	block?: Block;
	/** The element as it is in the doc; absent on a wanted piece. */
	element?: XmlText;
	key: string;
	marks?: Marks;
	text?: string;
}

const textPieces = (text: string, marks: Marks): Piece[] => {
	const marked = stableJson(marks);
	return (text.match(PIECES) ?? []).map((word) => ({
		key: `${marked}${word}`,
		marks,
		text: word,
	}));
};

const piecesIn = (target: XmlText): Piece[] =>
	(
		target.toDelta() as { attributes?: Marks; insert: string | XmlText }[]
	).flatMap(({ attributes, insert }) => {
		if (typeof insert === "string") {
			return textPieces(insert, attributes ?? {});
		}
		const block = yTextToSlateElement(insert) as unknown as Block;
		return { block, element: insert, key: blockKey(block) };
	});

const piecesOf = (children: readonly ContentNode[]): Piece[] =>
	children.flatMap((node) => {
		if (isTextLeaf(node)) {
			const { text, ...marks } = node;
			return textPieces(text, marks);
		}
		return { block: node, key: blockKey(node) };
	});

/** Pieces that stay, or the pieces that were there and the ones that come instead. */
type Run = { kept: number } | { added: Piece[]; removed: Piece[] };

/** How many of the longest common subsequence are left from each pair of positions on. */
const commonTable = (had: Piece[], wanted: Piece[]): Uint32Array[] => {
	const table = Array.from(
		{ length: had.length + 1 },
		() => new Uint32Array(wanted.length + 1)
	);
	for (let i = had.length - 1; i >= 0; i -= 1) {
		const row = table[i] as Uint32Array;
		const below = table[i + 1] as Uint32Array;
		for (let j = wanted.length - 1; j >= 0; j -= 1) {
			row[j] =
				had[i]?.key === wanted[j]?.key
					? (below[j + 1] as number) + 1
					: Math.max(below[j] as number, row[j + 1] as number);
		}
	}
	return table;
};

/** The runs between two lists of pieces that start and end differently. */
const middleRuns = (had: Piece[], wanted: Piece[]): Run[] => {
	if (had.length * wanted.length > MAX_LCS_CELLS) {
		return [{ added: wanted, removed: had }];
	}
	const table = commonTable(had, wanted);
	const at = (row: number, cell: number) => table[row]?.[cell] ?? 0;
	const runs: Run[] = [];
	let change: { added: Piece[]; removed: Piece[] } | null = null;
	let i = 0;
	let j = 0;
	while (i < had.length || j < wanted.length) {
		const before = had[i];
		const after = wanted[j];
		if (before && after && before.key === after.key) {
			runs.push({ kept: 1 });
			change = null;
			i += 1;
			j += 1;
			continue;
		}
		if (!change) {
			change = { added: [], removed: [] };
			runs.push(change);
		}
		if (after && (!before || at(i, j + 1) >= at(i + 1, j))) {
			change.added.push(after);
			j += 1;
		} else if (before) {
			change.removed.push(before);
			i += 1;
		}
	}
	return runs;
};

/** The smallest change from one list of pieces to another. Common ends are skipped first. */
const runsBetween = (had: Piece[], wanted: Piece[]): Run[] => {
	const max = Math.min(had.length, wanted.length);
	let prefix = 0;
	while (prefix < max && had[prefix]?.key === wanted[prefix]?.key) {
		prefix += 1;
	}
	let suffix = 0;
	while (
		suffix < max - prefix &&
		had.at(-(1 + suffix))?.key === wanted.at(-(1 + suffix))?.key
	) {
		suffix += 1;
	}
	return [
		{ kept: prefix },
		...middleRuns(
			had.slice(prefix, had.length - suffix),
			wanted.slice(prefix, wanted.length - suffix)
		),
	];
};

const wordsIn = (block: Block): string[] =>
	valueToPlainText([block]).toLowerCase().match(WORDS) ?? [];

/** From 0 to 1: how much of their words two blocks share. */
const likeness = (left: Block, right: Block): number => {
	const words = wordsIn(left);
	const others = wordsIn(right);
	if (words.length + others.length === 0) {
		return left.type === right.type ? 1 : 0;
	}
	const counts = new Map<string, number>();
	for (const word of words) {
		counts.set(word, (counts.get(word) ?? 0) + 1);
	}
	let shared = 0;
	for (const word of others) {
		const open = counts.get(word) ?? 0;
		if (open > 0) {
			counts.set(word, open - 1);
			shared += 1;
		}
	}
	return (2 * shared) / (words.length + others.length);
};

/** Where in `removed`, from `from` on, the block is that `added` was before its edit; -1 for none. */
const editedFrom = (removed: Piece[], from: number, added: Piece): number => {
	let best = -1;
	let most = SAME_BLOCK;
	const end = Math.min(removed.length, from + PAIR_WINDOW);
	for (let index = from; added.block && index < end; index += 1) {
		const block = removed[index]?.block;
		const score = block ? likeness(block, added.block) : 0;
		if (score > most || (best === -1 && score === most)) {
			best = index;
			most = score;
		}
	}
	return best;
};

interface DeltaStep {
	attributes?: Marks;
	delete?: number;
	insert?: unknown;
	retain?: number;
}

/** Length in Yjs: a word's characters, 1 for an element. */
const sizeOf = (pieces: readonly Piece[]): number =>
	pieces.reduce((sum, piece) => sum + (piece.text?.length ?? 1), 0);

/** Builds a Yjs delta, joining steps of the same kind. */
class DeltaBuilder {
	readonly steps: DeltaStep[] = [];
	changed = false;

	retain(count: number): void {
		const last = this.steps.at(-1);
		if (last?.retain !== undefined) {
			last.retain += count;
		} else if (count > 0) {
			this.steps.push({ retain: count });
		}
	}

	remove(pieces: readonly Piece[]): void {
		const count = sizeOf(pieces);
		if (count > 0) {
			this.steps.push({ delete: count });
			this.changed = true;
		}
	}

	insert(piece: Piece): void {
		this.changed = true;
		if (piece.block) {
			this.steps.push(
				...(slateNodesToInsertDelta([
					piece.block as unknown as SlateNode,
				]) as DeltaStep[])
			);
			return;
		}
		this.steps.push({ attributes: { ...piece.marks }, insert: piece.text });
	}
}

const updateAttributes = (target: XmlText, block: Block): boolean => {
	const { children: _, ...wanted } = block;
	const had = target.getAttributes() as Record<string, unknown>;
	let changed = false;
	for (const key of new Set([...Object.keys(had), ...Object.keys(wanted)])) {
		const value = wanted[key];
		if (stableJson(had[key]) === stableJson(value)) {
			continue;
		}
		changed = true;
		if (value === undefined) {
			target.removeAttribute(key);
		} else {
			target.setAttribute(key, value as string);
		}
	}
	return changed;
};

/** Writes one change: a block that was edited is edited in place, the rest is removed and added. */
const writeChange = (
	delta: DeltaBuilder,
	{ added, removed }: { added: Piece[]; removed: Piece[] }
): void => {
	let done = 0;
	for (const piece of added) {
		const from = editedFrom(removed, done, piece);
		const element = removed[from]?.element;
		if (element && piece.block) {
			delta.remove(removed.slice(done, from));
			if (updateAttributes(element, piece.block)) {
				delta.changed = true;
			}
			if (updateChildren(element, piece.block.children)) {
				delta.changed = true;
			}
			delta.retain(1);
			done = from + 1;
		} else {
			delta.insert(piece);
		}
	}
	delta.remove(removed.slice(done));
};

/** Makes an element hold `children`, touching only what differs. Returns whether it did. */
const updateChildren = (
	target: XmlText,
	children: readonly ContentNode[]
): boolean => {
	const had = piecesIn(target);
	const delta = new DeltaBuilder();
	let at = 0;
	for (const run of runsBetween(had, piecesOf(children))) {
		if ("kept" in run) {
			delta.retain(sizeOf(had.slice(at, at + run.kept)));
			at += run.kept;
		} else {
			writeChange(delta, run);
			at += run.removed.length;
		}
	}
	if (delta.steps.some((step) => step.retain === undefined)) {
		target.applyDelta(delta.steps, PRESERVE);
	}
	return delta.changed;
};

/**
 * Make the doc's content equal to `value` with the smallest change: a block
 * that stays keeps its Yjs items, and in a block that was edited only the
 * words that differ change. So concurrent edits elsewhere in the same
 * paragraph, and remote cursors, survive. Returns whether anything changed.
 */
export const replaceValue = (
	doc: Doc,
	value: PageValue,
	origin: Origin
): boolean =>
	doc.transact(() => updateChildren(getContent(doc), value), origin);
