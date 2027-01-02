import { describe, expect, test } from "bun:test";
import { decodeMessage, encodeMessage } from "../src/codec";
import { MANIFEST_BATCH, MAX_ASSET_BYTES } from "../src/constants";
import { FrameReader, FrameWriter, frame } from "../src/framing";
import { type Message, messageSchema } from "../src/messages";
import type { SendStream } from "../src/transport";
import { Pipe } from "./memory-transport";

const bytes = (...values: number[]) => Uint8Array.from(values);
const filled = (length: number, value: number) =>
	new Uint8Array(length).fill(value);
const asset = { hash: "ab".repeat(32), name: "cover image.png", size: 1234 };
const deviceId = "cd".repeat(32);

const samples: Message[] = [
	{ deviceName: "Jia's laptop", type: "hello", version: 1 },
	{
		entries: [{ deletedAt: 1_765_000_000_000, docId: "page-1" }],
		type: "tombstones",
	},
	{
		done: true,
		entries: [
			{
				deleteSetDigest: bytes(9, 9),
				docId: "page-1",
				stateVector: bytes(1, 2, 3),
			},
		],
		type: "docs",
	},
	{ done: false, entries: [], type: "docs" },
	{ done: true, entries: [asset], type: "assets" },
	{ docId: "page-1", type: "update", update: bytes(0, 0, 255) },
	{ docId: "page-1", type: "want-full" },
	{ docId: "page-1", type: "full", update: bytes(7) },
	{ deletedAt: 42, docId: "page-2", type: "delete" },
	{ asset, type: "asset-have" },
	{ asset: { ...asset, folder: "" }, type: "asset-have" },
	{ asset: { ...asset, folder: "Trips/My photos" }, type: "asset-have" },
	{ hash: asset.hash, offset: 0, type: "asset-want" },
	{ hash: asset.hash, offset: 300_000, type: "asset-want" },
	{ asset, offset: 1000, type: "asset-data" },
	{ type: "ping" },
	{ type: "unpair" },
	{ commit: filled(32, 1), type: "pair-commit" },
	{ nonce: filled(16, 2), type: "pair-challenge" },
	{
		deviceName: "Phone",
		nonce: filled(16, 3),
		proof: filled(32, 4),
		ticket: "endpointabc",
		type: "pair-request",
	},
	{
		deviceId,
		deviceName: "Desktop",
		proof: filled(32, 5),
		ticket: "endpointdef",
		type: "pair-accept",
	},
	{ type: "pair-confirm" },
	{ reason: "cancelled", type: "pair-reject" },
];

/** Messages that encode but break the schema, as a hostile peer could send them. */
const refused: unknown[] = [
	{ commit: filled(31, 1), type: "pair-commit" },
	{ nonce: filled(17, 2), type: "pair-challenge" },
	{ asset: { ...asset, name: "../evil" }, type: "asset-have" },
	{ asset: { ...asset, name: ".hidden" }, type: "asset-have" },
	{ asset: { ...asset, name: "CON.txt" }, type: "asset-have" },
	{ asset: { ...asset, name: "evil.png." }, type: "asset-have" },
	{ asset: { ...asset, folder: ".." }, type: "asset-have" },
	{ asset: { ...asset, folder: "a/../b" }, type: "asset-have" },
	{ asset: { ...asset, folder: "/etc" }, type: "asset-have" },
	{ asset: { ...asset, folder: "C:" }, type: "asset-have" },
	{ asset: { ...asset, folder: "a\\b" }, type: "asset-have" },
	{ asset: { ...asset, folder: ".ground/sync" }, type: "asset-have" },
	{ asset: { ...asset, folder: "node_modules" }, type: "asset-have" },
	{ asset: { ...asset, hash: "not-a-hash" }, type: "asset-have" },
	{
		asset: { ...asset, size: MAX_ASSET_BYTES + 1 },
		offset: 0,
		type: "asset-data",
	},
	{ docId: "../../etc", type: "want-full" },
	{ docId: "page-1", type: "update", update: new Uint8Array() },
	{ reason: "because", type: "pair-reject" },
	{
		deviceId: "ABC",
		deviceName: "Desktop",
		proof: filled(32, 0),
		ticket: "endpointdef",
		type: "pair-accept",
	},
];

/** The sending end of a pipe, as a connection hands it out. */
const sendInto = (pipe: Pipe): SendStream => ({
	finish: () => {
		pipe.end();
		return Promise.resolve();
	},
	write: (chunk) => {
		pipe.push(chunk);
		return Promise.resolve();
	},
});

describe("codec", () => {
	test("every message type round trips", () => {
		const types = new Set(samples.map((message) => message.type));
		expect(types.size).toBe(messageSchema.options.length);
		for (const message of samples) {
			expect(decodeMessage(encodeMessage(message))).toEqual(message);
		}
	});

	test("rejects unknown tags, trailing bytes and truncated messages", () => {
		expect(() => decodeMessage(bytes(99))).toThrow("Unknown message tag");
		const ping = encodeMessage({ type: "ping" });
		expect(() => decodeMessage(Uint8Array.from([...ping, 1]))).toThrow(
			"Trailing bytes"
		);
		const docs = encodeMessage(samples[2] as Message);
		expect(() => decodeMessage(docs.subarray(0, docs.length - 3))).toThrow();
	});

	test("refuses fields out of bounds before any code reads them", () => {
		for (const message of refused) {
			const payload = encodeMessage(message as Message);
			expect(() => decodeMessage(payload)).toThrow();
		}
	});

	test("refuses a string that is not valid UTF-8", () => {
		// want-full (tag 5) with the doc id "page-1", then the same id with its last byte
		// replaced by a lone UTF-8 continuation byte.
		const docId = Array.from(new TextEncoder().encode("page-1"));
		expect(decodeMessage(bytes(5, docId.length, ...docId))).toEqual({
			docId: "page-1",
			type: "want-full",
		});
		const broken = [...docId.slice(0, -1), 0x80];
		expect(() => decodeMessage(bytes(5, broken.length, ...broken))).toThrow(
			"not valid"
		);
	});

	test("a length past the end of a frame cut from a larger buffer is refused", () => {
		// want-full claiming a 10-byte doc id, framed inside a buffer that has those bytes after it.
		const buffer = bytes(5, 10, ...filled(20, 0x61));
		expect(() => decodeMessage(buffer.subarray(0, 3))).toThrow(
			"Unexpected end of message"
		);
	});

	test("a docs manifest decodes field by field in wire order", () => {
		const entries = Array.from({ length: 3 }, (_, i) => ({
			deleteSetDigest: filled(32, i),
			docId: `page-${i}`,
			stateVector: bytes(1, i, 4),
		}));
		const message: Message = { done: false, entries, type: "docs" };
		expect(decodeMessage(encodeMessage(message))).toEqual(message);
	});

	test("refuses a list longer than a batch before reading its items", () => {
		const entries = Array.from({ length: MANIFEST_BATCH + 1 }, (_, i) => ({
			deletedAt: i,
			docId: `page-${i}`,
		}));
		const payload = encodeMessage({ entries, type: "tombstones" });
		expect(() => decodeMessage(payload)).toThrow("over the limit");
	});

	test("frames read back in order, then raw bytes, then the end", async () => {
		const pipe = new Pipe();
		const writer = new FrameWriter(sendInto(pipe));
		for (const message of samples) {
			writer.send(message).catch(() => undefined);
		}
		await writer.raw(bytes(5, 6, 7));
		await writer.finish();
		const reader = new FrameReader(pipe, 1024);
		for (const message of samples) {
			// biome-ignore lint/performance/noAwaitInLoops: frames are read back in the order they were written
			expect(await reader.next()).toEqual(message);
		}
		expect(await reader.chunk(10)).toEqual(bytes(5, 6, 7));
		expect(await reader.chunk(10)).toBeNull();
	});

	test("a stream that ends between frames reads as its end", async () => {
		const pipe = new Pipe();
		pipe.push(frame({ type: "ping" }));
		pipe.end();
		const reader = new FrameReader(pipe, 1024);
		expect(await reader.next()).toEqual({ type: "ping" });
		expect(await reader.next()).toBeNull();
	});

	test("a stream that ends inside a frame is an error", async () => {
		const pipe = new Pipe();
		const framed = frame({ deviceName: "Desk", type: "hello", version: 1 });
		pipe.push(framed.subarray(0, framed.length - 2));
		pipe.end();
		await expect(new FrameReader(pipe, 1024).next()).rejects.toThrow(
			"ended inside a frame"
		);
	});

	test("refuses a frame over the size limit from its header", async () => {
		const pipe = new Pipe();
		pipe.push(bytes(0, 0, 4, 1));
		await expect(new FrameReader(pipe, 1024).next()).rejects.toThrow(
			"over the limit"
		);
	});

	test("a frame that stops arriving is an error", async () => {
		const pipe = new Pipe();
		pipe.push(bytes(0, 0, 0, 10, 1));
		await expect(new FrameReader(pipe, 1024, 50).next()).rejects.toThrow(
			"stalled"
		);
	});

	test("the frame header is the big-endian length", () => {
		const framed = frame({ type: "ping" });
		expect(Array.from(framed.subarray(0, 4))).toEqual([
			0,
			0,
			0,
			framed.length - 4,
		]);
	});
});
