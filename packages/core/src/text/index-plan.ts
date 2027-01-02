/** What the meaning search reads, in which order, and when. */

/** Texts up to this long go together whatever their lengths: padding them costs next to nothing. */
const SHORT_CHARS = 200;
/** The longest text read together with a shorter one, as a multiple of its length. */
const LENGTH_SPREAD = 1.5;

/**
 * The places of `texts` in groups of at most `most`, each of texts of about
 * one length. A model fills every text up to the longest in its group, so a
 * short one beside a long one costs as much as the long one.
 */
export const lengthBatches = (
	texts: readonly string[],
	most: number
): number[][] => {
	const order = texts
		.map((text, place) => ({ length: text.length, place }))
		.sort((left, right) => left.length - right.length);
	const batches: number[][] = [];
	let batch: number[] = [];
	let longest = 0;
	for (const { length, place } of order) {
		if (batch.length === 0 || batch.length >= most || length > longest) {
			batch = [];
			batches.push(batch);
			longest = Math.max(SHORT_CHARS, length * LENGTH_SPREAD);
		}
		batch.push(place);
	}
	return batches;
};

/** The notes used last first, as listed in `recent`; the others keep their order. */
export const usedFirst = <T extends { path: string }>(
	notes: readonly T[],
	recent: readonly string[]
): T[] => {
	const places = new Map(recent.map((path, place) => [path, place]));
	const placeOf = ({ path }: T) => places.get(path) ?? recent.length;
	return [...notes].sort((left, right) => placeOf(left) - placeOf(right));
};

/** For each text the vector it already has among `chunks`, so only new text is read by the model. */
export const knownVectors = <V>(
	texts: readonly string[],
	chunks: readonly { text: string; vector: V }[] = []
): (V | undefined)[] => {
	const known = new Map(chunks.map(({ text, vector }) => [text, vector]));
	return texts.map((text) => known.get(text));
};

/**
 * How long to wait for a pause before work starts: `quiet` after the latest
 * change, but not past `longest` after the first one, so steady changes do
 * not hold it off for ever. Times are in milliseconds.
 */
export const pauseLeft = (
	first: number,
	now: number,
	{ longest, quiet }: { longest: number; quiet: number }
): number => Math.max(0, Math.min(quiet, first + longest - now));
