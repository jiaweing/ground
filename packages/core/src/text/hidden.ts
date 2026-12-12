/**
 * Characters that are invisible or reorder text, so they can disguise a name in the UI or a log
 * (`photo\u202egnp.exe` shows as `photoexe.png`): control characters, bidi embeddings, overrides
 * and isolates, the Arabic letter mark, zero-width and other format characters, the word joiner,
 * the byte order mark, and the line and paragraph separators.
 */
const HIDDEN_CHAR =
	/[\p{Cc}\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u;
const HIDDEN_CHARS = new RegExp(HIDDEN_CHAR.source, "gu");

/** True when `value` holds a hidden character. */
export const hasHiddenChars = (value: string): boolean =>
	HIDDEN_CHAR.test(value);

/** `value` with every hidden character removed. */
export const stripHiddenChars = (value: string): string =>
	value.replace(HIDDEN_CHARS, "");
