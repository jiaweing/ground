/**
 * The one search order of every list to choose from (from the mobilecn picker
 * parts): the same name, a name that starts with the text, a name that holds
 * it, then the other words that stand for the row.
 */

/** What a row is found by: its name, and the other words that stand for it. */
export interface Words {
	more?: readonly string[];
	name: string;
}

/** `at` is how well a row fits: the lower, the better. */
export interface Found<T> {
	at: number;
	one: T;
}

const EXACT = 0;
const STARTS = 1;
const CONTAINS = 2;
/** The other words in the same order, after every name. */
const MORE = 3;
/** Only something like the text was found. */
export const TYPO = 6;
const NEVER = 9;

const SIGNS = /[-_./:\s]+/g;
const SPACES = /\s+/g;
const PLAIN = /^[ -~]*$/;
/** Accents, and the signs that only say whether an emoji has colours. */
const ACCENTS = /[\u0300-\u036f]|[\ufe0e\ufe0f]/g;
const ODD = /[ßæœøđłıς‘’]/g;
/** What is typed for letters that are not just a letter with an accent. */
const TYPED_AS: Record<string, string> = {
	ß: "ss",
	æ: "ae",
	ø: "o",
	đ: "d",
	ı: "i",
	ł: "l",
	œ: "oe",
	ς: "σ",
	// An iPhone types these.
	"‘": "'",
	"’": "'",
};

/** Small letters without accents, and one space for each of the `gaps`. */
const fold = (text: string, gaps: RegExp): string => {
	const letters = PLAIN.test(text)
		? text.toLowerCase()
		: text
				.normalize("NFD")
				.replace(ACCENTS, "")
				.normalize("NFC")
				.toLowerCase()
				.replace(ODD, (letter) => TYPED_AS[letter] ?? letter);
	return letters.replace(gaps, " ").trim();
};

const rankIn = (text: string, query: string): number => {
	if (text === query) {
		return EXACT;
	}
	if (text.startsWith(query)) {
		return STARTS;
	}
	return text.includes(query) ? CONTAINS : NEVER;
};

/** Letters wrong, missing, too many or swapped in the start of `text`. */
const mistakes = (word: string, text: string): number => {
	// A start much longer than the word only adds mistakes.
	const length = Math.min(text.length, word.length + 2);
	const rows = [Array.from({ length: length + 1 }, (_, at) => at)];
	const cell = (i: number, j: number) =>
		rows[i]?.[j] ?? Number.POSITIVE_INFINITY;
	for (let i = 1; i <= word.length; i += 1) {
		const row = [i];
		rows.push(row);
		for (let j = 1; j <= length; j += 1) {
			const isSwapped =
				word[i - 1] === text[j - 2] && word[i - 2] === text[j - 1];
			row.push(
				Math.min(
					cell(i - 1, j) + 1,
					cell(i, j - 1) + 1,
					cell(i - 1, j - 1) + (word[i - 1] === text[j - 1] ? 0 : 1),
					isSwapped ? cell(i - 2, j - 2) + 1 : Number.POSITIVE_INFINITY
				)
			);
		}
	}
	return Math.min(...(rows.at(-1) ?? []));
};

/** Mistakes a word may have; short words have too many neighbours for any. */
const allowed = (word: string): number => {
	if (word.length < 4) {
		return 0;
	}
	return word.length < 8 ? 1 : 2;
};

const isNear = (word: string, texts: readonly string[]): boolean => {
	const most = allowed(word);
	return texts.some(
		(text) =>
			text.includes(word) ||
			(most > 0 &&
				text
					.split(" ")
					.some((part) => part[0] === word[0] && mistakes(word, part) <= most))
	);
};

interface Row<T> {
	more: string[];
	name: string;
	one: T;
}

const rank = <T>(
	{ more, name }: Row<T>,
	query: string,
	words: readonly string[]
): number => {
	const own = rankIn(name, query);
	if (own < NEVER) {
		return own;
	}
	if (words.every((word) => name.includes(word))) {
		return CONTAINS;
	}
	const other = Math.min(NEVER, ...more.map((word) => rankIn(word, query)));
	if (other < NEVER) {
		return MORE + other;
	}
	const hasAll = words.every(
		(word) => name.includes(word) || more.some((text) => text.includes(word))
	);
	return hasAll ? MORE + CONTAINS : NEVER;
};

/**
 * What fits `text`, the best first. Equal rows take the order of `tie`, or the
 * one they came in. Rows with a small typing mistake are found only when
 * nothing else is.
 */
export const find = <T>(
	all: readonly T[],
	text: string,
	wordsOf: (one: T) => Words,
	tie: (a: T, b: T) => number = () => 0
): Found<T>[] => {
	// Somebody who types only a sign looks for that sign.
	const gaps = fold(text, SIGNS) ? SIGNS : SPACES;
	const query = fold(text, gaps);
	if (!query) {
		return [];
	}
	// What was typed without a space, such as 2027-01, belongs together.
	const words = text
		.trim()
		.split(SPACES)
		.map((word) => fold(word, gaps))
		.filter(Boolean);
	const rows = all.map((one): Row<T> => {
		const { more = [], name } = wordsOf(one);
		return {
			more: more.map((word) => fold(word, gaps)),
			name: fold(name, gaps),
			one,
		};
	});

	let found = rows
		.map((row) => ({ at: rank(row, query, words), one: row.one }))
		.filter(({ at }) => at < NEVER);
	if (found.length === 0) {
		const single = query.split(" ");
		found = rows
			.filter(({ more, name }) =>
				single.every((word) => isNear(word, [name, ...more]))
			)
			.map(({ one }) => ({ at: TYPO, one }));
	}
	return found.sort((a, b) => a.at - b.at || tie(a.one, b.one));
};
