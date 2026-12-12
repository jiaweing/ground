/**
 * Turning a question about the notes into a prompt with numbered sources, and an answer that
 * cites them back into links. Provider calls live in the app; this part is plain text work.
 */

/** A page as the chat sees it: its text one line per block, as from `plainLines`. */
export interface AskDoc {
	lines: readonly string[];
	path: string;
	title: string;
}

/** A page given to the model, numbered from 1 in the prompt. */
export interface AskSource {
	/** Lines sent to the model, in page order. */
	lines: readonly string[];
	n: number;
	path: string;
	title: string;
}

/** One piece of an answer: text, or a citation of source `n`. */
export type AnswerPart =
	| { kind: "text"; text: string }
	| { kind: "cite"; n: number };

const STOP_WORDS = new Set(
	"a about after all also an and any are as at be been but by can could did do does for from had has have how i if in into is it its me my no not of on or our so than that the their them then there these they this to was we were what when where which who why will with would you your".split(
		" "
	)
);
const WORD = /[\p{L}\p{N}]+/gu;
const MIN_WORD = 3;

/** The words of a question worth matching: lower-cased, no stop words, no repeats. */
export const keywords = (question: string): string[] => {
	const found = new Set<string>();
	for (const [word] of question.toLowerCase().matchAll(WORD)) {
		if (word.length >= MIN_WORD && !STOP_WORDS.has(word)) {
			found.add(word);
		}
	}
	return [...found];
};

const hits = (text: string, words: readonly string[]): number => {
	const lower = text.toLowerCase();
	let count = 0;
	for (const word of words) {
		if (lower.includes(word)) {
			count += 1;
		}
	}
	return count;
};

/** How well a page fits the question's words: title matches count three times. */
const pageScore = (doc: AskDoc, words: readonly string[]): number => {
	if (words.length === 0) {
		return 0;
	}
	let score = hits(doc.title, words) * 3;
	for (const line of doc.lines) {
		score += hits(line, words);
	}
	return score;
};

export interface PickOptions {
	/** Most characters of page text to send, across all sources. */
	budget?: number;
	/** Most pages to send. */
	limit?: number;
	/** Pages found by meaning, best first. They join after the best word matches. */
	meaning?: readonly string[];
}

const BUDGET = 12_000;
const LIMIT = 6;
const NEIGHBOURS = 2;

/**
 * The lines of a page to send: all of it when it fits, else the lines around the question's
 * words, else its first lines.
 */
const excerpt = (
	doc: AskDoc,
	words: readonly string[],
	budget: number
): string[] => {
	const total = doc.lines.reduce((sum, line) => sum + line.length + 1, 0);
	if (total <= budget) {
		return [...doc.lines];
	}
	const keep = new Set<number>();
	doc.lines.forEach((line, index) => {
		if (hits(line, words) > 0) {
			for (
				let near = Math.max(0, index - NEIGHBOURS);
				near <= Math.min(doc.lines.length - 1, index + NEIGHBOURS);
				near += 1
			) {
				keep.add(near);
			}
		}
	});
	const order =
		keep.size > 0 ? [...keep].sort((a, b) => a - b) : doc.lines.keys();
	const out: string[] = [];
	let used = 0;
	for (const index of order) {
		const line = doc.lines[index] ?? "";
		if (used + line.length + 1 > budget) {
			break;
		}
		out.push(line);
		used += line.length + 1;
	}
	return out;
};

/**
 * The pages to answer from, numbered from 1: the best word matches, then pages found by
 * meaning, within the character budget.
 */
export const pickSources = (
	docs: readonly AskDoc[],
	question: string,
	options: PickOptions = {}
): AskSource[] => {
	const budget = options.budget ?? BUDGET;
	const limit = options.limit ?? LIMIT;
	const words = keywords(question);
	const byPath = new Map(docs.map((doc) => [doc.path, doc]));
	const ranked = docs
		.map((doc) => ({ doc, score: pageScore(doc, words) }))
		.filter((entry) => entry.score > 0)
		.sort((a, b) => b.score - a.score)
		.map((entry) => entry.doc);
	const chosen: AskDoc[] = [];
	const seen = new Set<string>();
	const add = (doc: AskDoc | undefined) => {
		if (doc && !seen.has(doc.path) && chosen.length < limit) {
			seen.add(doc.path);
			chosen.push(doc);
		}
	};
	// Two word matches first, then meaning, then the remaining word matches.
	for (const doc of ranked.slice(0, 2)) {
		add(doc);
	}
	for (const path of options.meaning ?? []) {
		add(byPath.get(path));
	}
	for (const doc of ranked.slice(2)) {
		add(doc);
	}
	const share = Math.max(1, Math.floor(budget / Math.max(1, chosen.length)));
	return chosen.map((doc, index) => ({
		lines: excerpt(doc, words, share),
		n: index + 1,
		path: doc.path,
		title: doc.title,
	}));
};

/** The system prompt: how to answer and cite, then the sources. */
export const systemPrompt = (sources: readonly AskSource[]): string => {
	const intro = [
		"You answer questions about the user's notes in Ground, a notes app.",
		"Use the notes below. Cite each claim from them with the source number in square brackets right after it, like [1] or [2][3].",
		"Example: The flight leaves at 09:40 [1] and the hotel is booked for 4 nights [2].",
		"Only cite sources that hold the claim. If the notes do not hold the answer, say so in one sentence, then answer from general knowledge without citations if you can.",
		"Answer in the language of the question. Use Markdown: short paragraphs, lists where they help. Do not repeat the question.",
	].join("\n");
	if (sources.length === 0) {
		return `${intro}\n\nNo notes matched this question.`;
	}
	const blocks = sources.map(
		(source) =>
			`<source n="${source.n}" title="${source.title.replaceAll('"', "'")}">\n${source.lines.join("\n")}\n</source>`
	);
	return `${intro}\n\nNotes:\n\n${blocks.join("\n\n")}`;
};

const CITATION = /\[(\d{1,2})\]/g;
const SENTENCE_END = /[.!?\n]\s/;

/** An answer split into text and citations of sources that exist. Other bracketed numbers stay text. */
export const parseAnswer = (
	answer: string,
	sourceCount: number
): AnswerPart[] => {
	const parts: AnswerPart[] = [];
	let last = 0;
	const pushText = (text: string) => {
		if (!text) {
			return;
		}
		const previous = parts.at(-1);
		if (previous?.kind === "text") {
			previous.text += text;
		} else {
			parts.push({ kind: "text", text });
		}
	};
	for (const match of answer.matchAll(CITATION)) {
		const n = Number(match[1]);
		if (n < 1 || n > sourceCount) {
			continue;
		}
		pushText(answer.slice(last, match.index));
		parts.push({ kind: "cite", n });
		last = match.index + match[0].length;
	}
	pushText(answer.slice(last));
	return parts;
};

/** Source numbers an answer cites, in the order first cited. */
export const citedSources = (answer: string, sourceCount: number): number[] => {
	const order: number[] = [];
	for (const part of parseAnswer(answer, sourceCount)) {
		if (part.kind === "cite" && !order.includes(part.n)) {
			order.push(part.n);
		}
	}
	return order;
};

const MIN_SHARED = 2;

/**
 * For an answer that cites nothing (small local models often skip the marks): the sources
 * whose lines share at least two words with it, best first, each with its best line.
 */
export const supportingSources = (
	answer: string,
	sources: readonly AskSource[]
): { line: string; n: number }[] => {
	const words = keywords(answer);
	const found: { line: string; n: number; score: number }[] = [];
	for (const source of sources) {
		let best = "";
		let bestScore = 0;
		for (const line of source.lines) {
			const score = hits(line, words);
			if (score > bestScore) {
				best = line;
				bestScore = score;
			}
		}
		if (bestScore >= MIN_SHARED) {
			found.push({ line: best, n: source.n, score: bestScore });
		}
	}
	return found
		.sort((a, b) => b.score - a.score || a.n - b.n)
		.map(({ line, n }) => ({ line, n }));
};

/**
 * The line of a source that best backs the answer text before citation `n`: the line sharing
 * the most words with the sentence that cites it. Falls back to the source's first line.
 */
export const citedLine = (answer: string, source: AskSource): string | null => {
	const marker = `[${source.n}]`;
	const at = answer.indexOf(marker);
	const before = at >= 0 ? answer.slice(0, at) : answer;
	const sentence = before.split(SENTENCE_END).at(-1) ?? before;
	const words = keywords(sentence);
	let best: string | null = source.lines[0] ?? null;
	let bestScore = 0;
	for (const line of source.lines) {
		const score = hits(line, words);
		if (score > bestScore) {
			best = line;
			bestScore = score;
		}
	}
	return best;
};
