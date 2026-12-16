import { splitFrontMatter } from "../files/front-matter";

/** A page as the quick search sees it: its title, where it sits, and its text one line per block. */
export interface SearchDoc {
	lines: readonly string[];
	/** Titles of the pages above it, outermost first. */
	parents: readonly string[];
	path: string;
	title: string;
}

export interface TitleHit {
	parents: readonly string[];
	path: string;
	title: string;
}

/** One line of a page that holds the query, cut down to the part around the match. */
export interface ContentHit extends TitleHit {
	after: string;
	before: string;
	match: string;
}

export interface SearchResult {
	content: ContentHit[];
	pages: TitleHit[];
}

const FENCE = /^\s*(```|~~~)/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const HORIZONTAL_RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const BLOCK_PREFIX =
	/^\s*(?:>\s*)*(?:\[![a-z]+\][+-]?\s*\S*\s*)?(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/;
const IMAGE = /!\[([^\]]*)\]\([^)]*\)/g;
const LINK = /\[([^\]]*)\]\([^)]*\)/g;
const WIKI_LINK = /\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g;
const HTML_TAG = /<\/?[a-zA-Z][^>]*>/g;
const MARKS = /(\*\*|__|~~|==|\*|`)/g;
const TABLE_PIPES = /\s*\|\s*/g;
const SPACES = /\s+/g;
const WORDS = /\s+/;

/** Removes HTML tags until none is left, so a tag split by another (`<<b>i>`) goes too. */
const stripTags = (line: string): string => {
	let previous = line;
	let next = line.replace(HTML_TAG, "");
	while (next !== previous) {
		previous = next;
		next = next.replace(HTML_TAG, "");
	}
	return next;
};

/** One line of Markdown as the reader sees it: no block markers, link syntax or emphasis marks. */
const plainLine = (line: string): string =>
	stripTags(
		line
			.replace(BLOCK_PREFIX, "")
			.replace(IMAGE, "$1")
			.replace(
				WIKI_LINK,
				(_all, target: string, label?: string) => label ?? target
			)
			.replace(LINK, "$1")
	)
		.replace(MARKS, "")
		.replace(TABLE_PIPES, " ")
		.replace(SPACES, " ")
		.trim();

/** The text of a page file, one entry per non-empty line, without front matter or Markdown syntax. */
export const plainLines = (file: string): string[] => {
	const { body } = splitFrontMatter(file);
	const lines: string[] = [];
	for (const raw of body.split("\n")) {
		if (FENCE.test(raw) || TABLE_RULE.test(raw) || HORIZONTAL_RULE.test(raw)) {
			continue;
		}
		const line = plainLine(raw);
		if (line) {
			lines.push(line);
		}
	}
	return lines;
};

/** Lower-cased and with accents folded, keeping one character per character so indexes still line up. */
const fold = (value: string): string =>
	Array.from(value, (char) => {
		const base = (char.normalize("NFD")[0] ?? char).toLowerCase();
		return base.length === char.length ? base : char;
	}).join("");

/** How well a title fits the query: lower is better, null when a query word is missing. */
const titleRank = (
	title: string,
	words: readonly string[],
	whole: string
): number | null => {
	const key = fold(title);
	if (!words.every((word) => key.includes(word))) {
		return null;
	}
	if (key === whole) {
		return 0;
	}
	if (key.startsWith(whole)) {
		return 1;
	}
	const starts = key.split(WORDS);
	if (words.every((word) => starts.some((start) => start.startsWith(word)))) {
		return 2;
	}
	return 3;
};

const CONTEXT = 32;

/** Cuts a long line down to the match with a little text on each side. */
const WORD_GAP = /\s/;

/** Moves a cut forward (or back) to the nearest space, so the snippet shows whole words. */
const wordCut = (line: string, cut: number, limit: number, step: 1 | -1) => {
	let at = cut;
	while (at !== limit && !WORD_GAP.test(line[step > 0 ? at - 1 : at] ?? " ")) {
		at += step;
	}
	return at === limit ? cut : at;
};

const snippet = (line: string, at: number, length: number) => {
	const start = wordCut(line, Math.max(0, at - CONTEXT), at, 1);
	const end = wordCut(
		line,
		Math.min(line.length, at + length + CONTEXT * 2),
		at + length,
		-1
	);
	return {
		after: `${line.slice(at + length, end)}${end < line.length ? "…" : ""}`,
		before: `${start > 0 ? "…" : ""}${line.slice(start, at)}`,
		match: line.slice(at, at + length),
	};
};

/**
 * Pages whose title holds every word of the query, best first, then pages whose text holds the
 * query, one line each. A page found by title is not repeated under its content.
 */
export const searchDocs = (
	docs: readonly SearchDoc[],
	query: string,
	limit = 20
): SearchResult => {
	const whole = fold(query.trim().replace(SPACES, " "));
	if (!whole) {
		return { content: [], pages: [] };
	}
	const words = whole.split(" ");
	const ranked = docs
		.map((doc) => ({ doc, rank: titleRank(doc.title, words, whole) }))
		.filter(
			(entry): entry is { doc: SearchDoc; rank: number } => entry.rank !== null
		)
		.sort(
			(a, b) =>
				a.rank - b.rank ||
				a.doc.title.length - b.doc.title.length ||
				a.doc.title.localeCompare(b.doc.title)
		)
		.slice(0, limit);
	const byTitle = new Set(ranked.map((entry) => entry.doc.path));
	const content: ContentHit[] = [];
	for (const doc of docs) {
		if (content.length >= limit) {
			break;
		}
		if (byTitle.has(doc.path)) {
			continue;
		}
		for (const line of doc.lines) {
			const at = fold(line).indexOf(whole);
			if (at >= 0) {
				content.push({
					parents: doc.parents,
					path: doc.path,
					title: doc.title,
					...snippet(line, at, whole.length),
				});
				break;
			}
		}
	}
	return {
		content,
		pages: ranked.map(({ doc }) => ({
			parents: doc.parents,
			path: doc.path,
			title: doc.title,
		})),
	};
};
