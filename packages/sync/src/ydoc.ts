import { blake3 } from "@noble/hashes/blake3.js";
import { createEncoder, toUint8Array, writeVarUint } from "lib0/encoding";
import {
	type Doc,
	decodeStateVector,
	decodeUpdate,
	encodeStateAsUpdate,
	encodeStateVector,
} from "yjs";

const DIGEST_BYTES = 16;

/** What a manifest says about one doc. */
export interface DocState {
	/** `deleteSetDigest(doc)`; deletions do not move the state vector, so it is compared too. */
	deleteSetDigest: Uint8Array;
	/** `Y.encodeStateVector(doc)`. */
	stateVector: Uint8Array;
}

/**
 * A digest of the doc's delete set that is equal on two docs with the same deletions, whatever the
 * order their updates arrived in. Client ids are sorted and adjacent ranges merged.
 */
export const deleteSetDigest = (doc: Doc): Uint8Array => {
	const onlyDeletes = encodeStateAsUpdate(doc, encodeStateVector(doc));
	const { ds } = decodeUpdate(onlyDeletes);
	const encoder = createEncoder();
	const clients = [...ds.clients.keys()].sort((a, b) => a - b);
	for (const client of clients) {
		const ranges = [...(ds.clients.get(client) ?? [])].sort(
			(a, b) => a.clock - b.clock
		);
		const merged: { clock: number; len: number }[] = [];
		for (const { clock, len } of ranges) {
			const last = merged.at(-1);
			if (last && clock <= last.clock + last.len) {
				last.len = Math.max(last.len, clock + len - last.clock);
			} else {
				merged.push({ clock, len });
			}
		}
		writeVarUint(encoder, client);
		writeVarUint(encoder, merged.length);
		for (const { clock, len } of merged) {
			writeVarUint(encoder, clock);
			writeVarUint(encoder, len);
		}
	}
	return blake3(toUint8Array(encoder), { dkLen: DIGEST_BYTES });
};

export const docStateOf = (doc: Doc): DocState => ({
	deleteSetDigest: deleteSetDigest(doc),
	stateVector: encodeStateVector(doc),
});

/** True when the bytes parse as a Yjs update; a peer's update is checked before it is applied. */
export const isWellFormedUpdate = (update: Uint8Array): boolean => {
	try {
		decodeUpdate(update);
		return true;
	} catch {
		return false;
	}
};

/** True when every clock in `ours` is already in `theirs`. */
export const stateVectorCovers = (
	theirs: Uint8Array,
	ours: Uint8Array
): boolean => {
	const peer = decodeStateVector(theirs);
	for (const [client, clock] of decodeStateVector(ours)) {
		if ((peer.get(client) ?? 0) < clock) {
			return false;
		}
	}
	return true;
};

/** Both docs have content and share no client: their histories are unrelated. */
export const historiesUnrelated = (a: Uint8Array, b: Uint8Array): boolean => {
	const left = decodeStateVector(a);
	const right = decodeStateVector(b);
	if (left.size === 0 || right.size === 0) {
		return false;
	}
	for (const client of left.keys()) {
		if (right.has(client)) {
			return false;
		}
	}
	return true;
};
