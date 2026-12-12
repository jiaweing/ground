import { plainLines } from "./search";

/**
 * Pages as the meaning search sees them: passages of whole lines, short enough
 * for a small embedding model, and a vector ranking over them.
 */

/** Longest passage, in characters. Small models read about 512 tokens. */
export const CHUNK_CHARS = 1000;

const WORD_BREAK = /\s+/;

/** One line longer than `max`, cut between words. */
const splitLong = (line: string, max: number): string[] => {
	const parts: string[] = [];
	let part = "";
	for (const word of line.split(WORD_BREAK)) {
		if (part && part.length + 1 + word.length > max) {
			parts.push(part);
			part = "";
		}
		part = part ? `${part} ${word}` : word.slice(0, max);
	}
	if (part) {
		parts.push(part);
	}
	return parts;
};

/**
 * The text of a page file in passages of whole lines, each at most `max`
 * characters, in page order. A page with no text gives no passages.
 */
export const pageChunks = (file: string, max = CHUNK_CHARS): string[] => {
	const chunks: string[] = [];
	let chunk = "";
	for (const line of plainLines(file)) {
		for (const piece of line.length > max ? splitLong(line, max) : [line]) {
			if (chunk && chunk.length + 1 + piece.length > max) {
				chunks.push(chunk);
				chunk = "";
			}
			chunk = chunk ? `${chunk}\n${piece}` : piece;
		}
	}
	if (chunk) {
		chunks.push(chunk);
	}
	return chunks;
};

/** A short fingerprint of a page file, to tell whether it changed since it was indexed. */
export const textHash = (text: string): string => {
	// FNV-1a over UTF-16 units, two seeds for 64 bits: collisions only cost a skipped re-index.
	let first = 0x81_1c_9d_c5;
	let second = 0x01_00_01_93;
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index);
		// biome-ignore lint/suspicious/noBitwiseOperators: FNV-1a is defined with XOR
		first = Math.imul(first ^ code, 0x01_00_01_93);
		// biome-ignore lint/suspicious/noBitwiseOperators: FNV-1a is defined with XOR
		second = Math.imul(second ^ code, 0x5b_d1_e9_95);
	}
	const hex = (value: number) =>
		(value < 0 ? value + 2 ** 32 : value).toString(16);
	return `${hex(first)}${hex(second)}:${text.length}`;
};

/** Dot product; the same as cosine similarity for unit-length vectors. */
export const dot = (
	left: ArrayLike<number>,
	right: ArrayLike<number>
): number => {
	const length = Math.min(left.length, right.length);
	let sum = 0;
	for (let index = 0; index < length; index += 1) {
		sum += (left[index] ?? 0) * (right[index] ?? 0);
	}
	return sum;
};

/** The vector scaled to unit length (a zero vector stays as it is). */
export const unit = (
	vector: ArrayLike<number>,
	dims?: number
): Float32Array => {
	const out = Float32Array.from(
		{ length: Math.min(dims ?? vector.length, vector.length) },
		(_value, index) => vector[index] ?? 0
	);
	const length = Math.sqrt(dot(out, out));
	if (length > 0) {
		for (let index = 0; index < out.length; index += 1) {
			out[index] = (out[index] ?? 0) / length;
		}
	}
	return out;
};

export interface IndexedChunk {
	text: string;
	vector: ArrayLike<number>;
}

export interface IndexedPage {
	chunks: readonly IndexedChunk[];
	path: string;
}

export interface MeaningHit {
	path: string;
	score: number;
	/** The passage that matched best. */
	text: string;
}

/** Pages ranked by their best passage against `query`, best first, at most `limit`. */
export const rankPages = (
	query: ArrayLike<number>,
	pages: Iterable<IndexedPage>,
	limit: number,
	minScore = Number.NEGATIVE_INFINITY
): MeaningHit[] => {
	const hits: MeaningHit[] = [];
	for (const page of pages) {
		let best: MeaningHit | null = null;
		for (const chunk of page.chunks) {
			const score = dot(query, chunk.vector);
			if (score >= minScore && (!best || score > best.score)) {
				best = { path: page.path, score, text: chunk.text };
			}
		}
		if (best) {
			hits.push(best);
		}
	}
	return hits.sort((left, right) => right.score - left.score).slice(0, limit);
};
