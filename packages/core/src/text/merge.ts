import { diff3Merge, diffIndices } from "node-diff3";

/**
 * Brings together two texts that were both made from `base`, as when a page is
 * typed in here while the same file changes on another device. Each side's
 * changes are kept; where both changed the same words, both stay.
 */

/** Words, the space between them, and single signs. */
const TOKENS = /[\p{L}\p{N}_]+|\s|[^\p{L}\p{N}_\s]/gu;
const LINES = /[^\n]*\n|[^\n]+/g;
const WORD_END = /[\p{L}\p{N}]$/u;
const WORD_START = /^[\p{L}\p{N}]/u;
/** Comparing word by word takes time with the square of the length: longer parts stay whole. */
const MAX_TOKENS = 4000;

const partsOf = (text: string, pattern: RegExp): string[] =>
	text.match(pattern) ?? [];

/** Both sides, one after the other, unless one says it all. */
const both = (mine: string, theirs: string): string => {
	if (theirs.startsWith(mine) || theirs.endsWith(mine)) {
		return theirs;
	}
	if (mine.startsWith(theirs) || mine.endsWith(theirs)) {
		return mine;
	}
	const gap = WORD_END.test(mine) && WORD_START.test(theirs) ? " " : "";
	return `${mine}${gap}${theirs}`;
};

const mergeParts = (
	mine: string[],
	base: string[],
	theirs: string[],
	conflict: (mine: string[], base: string[], theirs: string[]) => string
): string =>
	diff3Merge(mine, base, theirs)
		.map((region) =>
			region.ok
				? region.ok.join("")
				: conflict(region.conflict.a, region.conflict.o, region.conflict.b)
		)
		.join("");

const mergeWords = (mine: string, base: string, theirs: string): string => {
	const sides = [mine, base, theirs].map((text) => partsOf(text, TOKENS));
	const [a = [], o = [], b = []] = sides;
	if (sides.some(({ length }) => length > MAX_TOKENS)) {
		return both(mine, theirs);
	}
	return mergeParts(a, o, b, (left, _, right) =>
		both(left.join(""), right.join(""))
	);
};

export const mergeText = (
	base: string,
	mine: string,
	theirs: string
): string => {
	if (mine === theirs || theirs === base) {
		return mine;
	}
	if (mine === base) {
		return theirs;
	}
	return mergeParts(
		partsOf(mine, LINES),
		partsOf(base, LINES),
		partsOf(theirs, LINES),
		(a, o, b) => mergeWords(a.join(""), o.join(""), b.join(""))
	);
};

/** `removed` items at `from` became `added` items at `to`. */
export interface ChangedRun {
	added: number;
	from: number;
	removed: number;
	to: number;
}

/** What changed between two lists, in order. */
export const changedRuns = (
	before: readonly string[],
	after: readonly string[]
): ChangedRun[] =>
	diffIndices([...before], [...after]).map(
		({ buffer1: [from, removed], buffer2: [to, added] }) => ({
			added,
			from,
			removed,
			to,
		})
	);
