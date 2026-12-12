import { withTimeout } from "./async";
import { concat } from "./bytes";
import { decodeMessage, encodeMessage } from "./codec";
import { ASSET_CHUNK_BYTES, STREAM_STALL_MS } from "./constants";
import type { Message } from "./messages";
import type { RecvStream, SendStream } from "./transport";

const HEADER_BYTES = 4;

/** Frames are a 4-byte big-endian length followed by one encoded message. */
export const frame = (message: Message): Uint8Array => {
	const payload = encodeMessage(message);
	const header = new Uint8Array(HEADER_BYTES);
	new DataView(header.buffer).setUint32(0, payload.length);
	return concat(header, payload);
};

/**
 * Reads frames from a stream. A frame over `maxBytes` is refused from its header, before any of
 * it is read, and a frame that stops arriving for `stallMs` is an error, so a peer can neither
 * make this side buffer more than `maxBytes` nor hold it on a half-sent frame.
 */
export class FrameReader {
	readonly #recv: RecvStream;
	readonly #maxBytes: number;
	readonly #stallMs: number;

	constructor(recv: RecvStream, maxBytes: number, stallMs = STREAM_STALL_MS) {
		this.#recv = recv;
		this.#maxBytes = maxBytes;
		this.#stallMs = stallMs;
	}

	/** The next message, or null when the peer ended the stream between frames. */
	async next(): Promise<Message | null> {
		const header = await this.#recv.readExact(HEADER_BYTES);
		if (!header) {
			return null;
		}
		const size = new DataView(header.buffer, header.byteOffset).getUint32(0);
		if (size > this.#maxBytes) {
			throw new Error(`Frame of ${size} bytes is over the limit`);
		}
		return decodeMessage(await this.bytes(size));
	}

	/** Exactly `size` raw bytes, read in chunks; throws when the stream ends or stalls first. */
	async bytes(size: number): Promise<Uint8Array> {
		const parts: Uint8Array[] = [];
		let received = 0;
		while (received < size) {
			// biome-ignore lint/performance/noAwaitInLoops: a frame arrives in order, one piece after the other
			const part = await this.chunk(
				Math.min(ASSET_CHUNK_BYTES, size - received)
			);
			if (!part) {
				throw new Error("The stream ended inside a frame");
			}
			parts.push(part);
			received += part.length;
		}
		return parts.length === 1 ? (parts[0] as Uint8Array) : concat(...parts);
	}

	/** Up to `limit` raw bytes, or null at the end of the stream. */
	chunk(limit: number): Promise<Uint8Array | null> {
		return withTimeout(
			this.#recv.read(limit),
			this.#stallMs,
			"The stream stalled"
		);
	}
}

/** Writes in call order; one write per frame, so frames never interleave. */
export class FrameWriter {
	readonly #send: SendStream;
	#tail: Promise<void> = Promise.resolve();

	constructor(send: SendStream) {
		this.#send = send;
	}

	send(message: Message): Promise<void> {
		return this.raw(frame(message));
	}

	raw(bytes: Uint8Array): Promise<void> {
		return this.#queue(() => this.#send.write(bytes));
	}

	finish(): Promise<void> {
		return this.#queue(() => this.#send.finish());
	}

	#queue(task: () => Promise<void>): Promise<void> {
		const next = this.#tail.then(task);
		this.#tail = next.catch(() => undefined);
		return next;
	}
}
