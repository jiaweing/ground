import {
	createDecoder,
	type Decoder,
	hasContent,
	readUint8,
	readVarUint,
} from "lib0/decoding";
import {
	createEncoder,
	type Encoder,
	toUint8Array,
	writeUint8,
	writeVarString,
	writeVarUint,
	writeVarUint8Array,
} from "lib0/encoding";
import { fromUtf8 } from "./bytes";
import { MANIFEST_BATCH } from "./constants";
import { type Message, type MessageType, messageSchema } from "./messages";

type Field =
	| "string"
	| "uint"
	| "bytes"
	| "bool"
	| "asset"
	| "tombstones"
	| "docs"
	| "assets";

interface Layout {
	fields: readonly (readonly [string, Field])[];
	/** Wire tag. Append only; a tag is never reused. */
	tag: number;
}

const LAYOUTS: Record<MessageType, Layout> = {
	"asset-data": {
		fields: [
			["asset", "asset"],
			["offset", "uint"],
		],
		tag: 10,
	},
	"asset-have": { fields: [["asset", "asset"]], tag: 8 },
	"asset-want": {
		fields: [
			["hash", "string"],
			["offset", "uint"],
		],
		tag: 9,
	},
	assets: {
		fields: [
			["entries", "assets"],
			["done", "bool"],
		],
		tag: 3,
	},
	delete: {
		fields: [
			["docId", "string"],
			["deletedAt", "uint"],
		],
		tag: 7,
	},
	docs: {
		fields: [
			["entries", "docs"],
			["done", "bool"],
		],
		tag: 2,
	},
	full: {
		fields: [
			["docId", "string"],
			["update", "bytes"],
		],
		tag: 6,
	},
	hello: {
		fields: [
			["version", "uint"],
			["deviceName", "string"],
		],
		tag: 0,
	},
	"pair-accept": {
		fields: [
			["proof", "bytes"],
			["deviceId", "string"],
			["deviceName", "string"],
			["ticket", "string"],
		],
		tag: 21,
	},
	"pair-challenge": { fields: [["nonce", "bytes"]], tag: 24 },
	"pair-commit": { fields: [["commit", "bytes"]], tag: 25 },
	"pair-confirm": { fields: [], tag: 22 },
	"pair-reject": { fields: [["reason", "string"]], tag: 23 },
	"pair-request": {
		fields: [
			["nonce", "bytes"],
			["proof", "bytes"],
			["deviceName", "string"],
			["ticket", "string"],
		],
		tag: 20,
	},
	ping: { fields: [], tag: 11 },
	tombstones: { fields: [["entries", "tombstones"]], tag: 1 },
	unpair: { fields: [], tag: 12 },
	update: {
		fields: [
			["docId", "string"],
			["update", "bytes"],
		],
		tag: 4,
	},
	"want-full": { fields: [["docId", "string"]], tag: 5 },
};

const TYPES = new Map(
	Object.entries(LAYOUTS).map(([type, layout]) => [
		layout.tag,
		type as MessageType,
	])
);

type Record_ = Record<string, unknown>;

const writeAsset = (e: Encoder, value: unknown) => {
	const asset = value as Record_;
	writeVarString(e, asset.hash as string);
	writeVarUint(e, asset.size as number);
	writeVarString(e, asset.name as string);
	writeUint8(e, asset.folder === undefined ? 0 : 1);
	if (asset.folder !== undefined) {
		writeVarString(e, asset.folder as string);
	}
};

const writeList = (
	e: Encoder,
	value: unknown,
	write: (item: Record_) => void
) => {
	const items = value as Record_[];
	writeVarUint(e, items.length);
	for (const item of items) {
		write(item);
	}
};

const writeField = (e: Encoder, kind: Field, value: unknown): void => {
	switch (kind) {
		case "string":
			writeVarString(e, value as string);
			return;
		case "uint":
			writeVarUint(e, value as number);
			return;
		case "bytes":
			writeVarUint8Array(e, value as Uint8Array);
			return;
		case "bool":
			writeUint8(e, value ? 1 : 0);
			return;
		case "asset":
			writeAsset(e, value);
			return;
		case "assets":
			writeList(e, value, (item) => writeAsset(e, item));
			return;
		case "tombstones":
			writeList(e, value, (item) => {
				writeVarString(e, item.docId as string);
				writeVarUint(e, item.deletedAt as number);
			});
			return;
		case "docs":
			writeList(e, value, (item) => {
				writeVarString(e, item.docId as string);
				writeVarUint8Array(e, item.stateVector as Uint8Array);
				writeVarUint8Array(e, item.deleteSetDigest as Uint8Array);
			});
			return;
		default:
			throw new Error(`Unknown field kind ${kind satisfies never}`);
	}
};

/**
 * A length-prefixed byte string, copied out of the frame. lib0's reader takes a view of the
 * underlying buffer without checking the length, so a frame cut from a larger buffer would let
 * a lying length read past its end.
 */
const readBytes = (d: Decoder): Uint8Array => {
	const length = readVarUint(d);
	if (length > d.arr.length - d.pos) {
		throw new Error("Unexpected end of message");
	}
	const bytes = d.arr.slice(d.pos, d.pos + length);
	d.pos += length;
	return bytes;
};

/** Strict UTF-8: a string with invalid bytes is refused, not patched with replacement characters. */
const readString = (d: Decoder): string => fromUtf8(readBytes(d));

const readBool = (d: Decoder): boolean => {
	// lib0's readUint8 does not check bounds.
	if (!hasContent(d)) {
		throw new Error("Unexpected end of message");
	}
	const value = readUint8(d);
	if (value > 1) {
		throw new Error("Invalid boolean");
	}
	return value === 1;
};

/*
 * Every reader below takes its fields into locals in wire order before building the object.
 * Reading inside an object literal would tie the wire order to the key order, which a key
 * sorter is free to change.
 */
const readAsset = (d: Decoder) => {
	const hash = readString(d);
	const size = readVarUint(d);
	const name = readString(d);
	const folder = readBool(d) ? readString(d) : undefined;
	return folder === undefined
		? { hash, name, size }
		: { folder, hash, name, size };
};

const readTombstone = (d: Decoder) => {
	const docId = readString(d);
	const deletedAt = readVarUint(d);
	return { deletedAt, docId };
};

const readDocEntry = (d: Decoder) => {
	const docId = readString(d);
	const stateVector = readBytes(d);
	const deleteSetDigest = readBytes(d);
	return { deleteSetDigest, docId, stateVector };
};

/** Refuses a count over the batch size before reading any item. */
const readList = <T>(d: Decoder, read: () => T): T[] => {
	const count = readVarUint(d);
	if (count > MANIFEST_BATCH) {
		throw new Error(`List of ${count} entries is over the limit`);
	}
	const items: T[] = [];
	for (let i = 0; i < count; i += 1) {
		items.push(read());
	}
	return items;
};

const readField = (d: Decoder, kind: Field): unknown => {
	switch (kind) {
		case "string":
			return readString(d);
		case "uint":
			return readVarUint(d);
		case "bytes":
			return readBytes(d);
		case "bool":
			return readBool(d);
		case "asset":
			return readAsset(d);
		case "assets":
			return readList(d, () => readAsset(d));
		case "tombstones":
			return readList(d, () => readTombstone(d));
		case "docs":
			return readList(d, () => readDocEntry(d));
		default:
			throw new Error(`Unknown field kind ${kind satisfies never}`);
	}
};

export const encodeMessage = (message: Message): Uint8Array => {
	const layout = LAYOUTS[message.type];
	const encoder = createEncoder();
	writeVarUint(encoder, layout.tag);
	const fields = message as unknown as Record_;
	for (const [name, kind] of layout.fields) {
		writeField(encoder, kind, fields[name]);
	}
	return toUint8Array(encoder);
};

/**
 * Decodes one message and validates it against the message schema. Throws on an unknown tag,
 * truncated or trailing bytes, and any field out of bounds.
 */
export const decodeMessage = (payload: Uint8Array): Message => {
	const decoder = createDecoder(payload);
	const tag = readVarUint(decoder);
	const type = TYPES.get(tag);
	if (!type) {
		throw new Error(`Unknown message tag ${tag}`);
	}
	const raw: Record_ = { type };
	for (const [name, kind] of LAYOUTS[type].fields) {
		raw[name] = readField(decoder, kind);
	}
	if (hasContent(decoder)) {
		throw new Error(`Trailing bytes after a ${type} message`);
	}
	return messageSchema.parse(raw);
};
