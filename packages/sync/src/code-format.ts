/**
 * How a pairing code is written and read. Apart from the rest of pairing, so an
 * app's window can use it without the code that needs Node.
 */

/** Crockford base32: no I, L, O or U, so a typed code survives being read aloud. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 10 characters, 50 bits: far beyond guessing in the code's lifetime, short enough to type. */
export const CODE_CHARS = 10;
const GROUP_CHARS = 5;
/** What the text in a QR code starts with. */
export const QR_PREFIX = "ground-pair:";
const SEPARATORS = /[\s-]+/g;
const CROCKFORD_ALIASES: Record<string, string> = { I: "1", L: "1", O: "0" };

export const groupCode = (chars: string): string =>
	`${chars.slice(0, GROUP_CHARS)}-${chars.slice(GROUP_CHARS)}`;

/** The characters of a typed code, with null for one that no code has. */
const typedChars = (input: string): (string | null)[] =>
	[...input.replace(SEPARATORS, "").toUpperCase()].map((char) => {
		const mapped = CROCKFORD_ALIASES[char] ?? char;
		return CODE_ALPHABET.includes(mapped) ? mapped : null;
	});

/** The canonical form of a typed code, or null when it cannot be one. */
export const normalizePairingCode = (input: string): string | null => {
	const chars = typedChars(input);
	return chars.length === CODE_CHARS && !chars.includes(null)
		? groupCode(chars.join(""))
		: null;
};

/**
 * What a field shows while a code is typed or pasted: capitals, the dash after
 * five characters, nothing that no code has. A QR code's text stays as it is.
 */
export const typedPairingCode = (input: string): string => {
	const text = input.trim();
	if (text.startsWith(QR_PREFIX)) {
		return text;
	}
	const chars = typedChars(text)
		.filter((char) => char !== null)
		.slice(0, CODE_CHARS)
		.join("");
	return chars.length > GROUP_CHARS ? groupCode(chars) : chars;
};

/** Whether a field holds a whole code, or the text of a QR code. */
export const isWholePairingCode = (text: string): boolean =>
	text.startsWith(QR_PREFIX) || normalizePairingCode(text) !== null;
