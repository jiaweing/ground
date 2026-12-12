import { timingSafeEqual } from "node:crypto";
import { blake3 } from "@noble/hashes/blake3.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export const utf8 = (text: string): Uint8Array => encoder.encode(text);
/** Throws on invalid UTF-8, so a peer cannot smuggle replacement characters past a check. */
export const fromUtf8 = (bytes: Uint8Array): string => decoder.decode(bytes);

export const concat = (...parts: Uint8Array[]): Uint8Array => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
};

export const constantTimeEqual = (a: Uint8Array, b: Uint8Array): boolean =>
	a.length === b.length && timingSafeEqual(a, b);

export const toHex = (bytes: Uint8Array): string =>
	Buffer.from(bytes).toString("hex");

export const blake3Hex = (bytes: Uint8Array): string => toHex(blake3(bytes));
