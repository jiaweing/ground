import { Limiter } from "./async";
import {
	ASSET_CHUNK_BYTES,
	ASSET_TRANSFERS_PER_PEER,
	MAX_SMALL_FRAME_BYTES,
	STREAM_STALL_MS,
} from "./constants";
import { FrameReader, FrameWriter } from "./framing";
import type { SyncAsset } from "./schemas";
import type { SyncStore } from "./store";
import type { Link, RecvStream } from "./transport";

/**
 * Assets travel one per unidirectional stream: an `asset-data` frame naming the asset and the
 * offset it starts at, then exactly the bytes from there to the end. The receiver takes only
 * assets it asked for, appends them to a partial file without holding them whole, and moves them
 * into the workspace once the size and the BLAKE3 hash match. A transfer that breaks off keeps
 * what arrived, and the next session asks for the rest only. Both directions run at most
 * `ASSET_TRANSFERS_PER_PEER` streams at once.
 */
export class AssetTransfer {
	readonly #link: Link;
	readonly #store: SyncStore;
	readonly #askAgain: (asset: SyncAsset) => void;
	readonly #stallMs: number;
	readonly #sendLimit = new Limiter(ASSET_TRANSFERS_PER_PEER);
	readonly #receiveLimit = new Limiter(ASSET_TRANSFERS_PER_PEER);
	/** Hashes asked of the peer and not received yet, with the offset asked for. */
	readonly #wanted = new Map<string, number>();
	/** Hashes the peer asked for that are queued or on their way. */
	readonly #sending = new Set<string>();
	/** Set in the constructor, so the type stays `boolean` rather than the literal `false`. */
	#closed: boolean;

	/**
	 * `askAgain` gets an asset to request again: one another transfer held when it was asked for,
	 * once that transfer ends, and one whose resumed bytes did not hash right, since what an
	 * earlier transfer left was not this asset's and has been dropped.
	 */
	constructor(
		link: Link,
		store: SyncStore,
		askAgain: (asset: SyncAsset) => void,
		stallMs = STREAM_STALL_MS
	) {
		this.#link = link;
		this.#store = store;
		this.#askAgain = askAgain;
		this.#stallMs = stallMs;
		this.#closed = false;
	}

	/**
	 * The offset to ask the peer for, or null when the asset is here already, on its way from
	 * this peer, or held by another transfer. In that last case `askAgain` gets the asset once
	 * the other transfer ends, so a transfer that breaks off does not leave it behind.
	 */
	async request(asset: SyncAsset): Promise<number | null> {
		const { inbox } = this.#store;
		const skip =
			this.#closed ||
			this.#wanted.has(asset.hash) ||
			this.#store.hasAsset(asset.hash);
		if (skip) {
			return null;
		}
		if (!inbox.claim(asset.hash)) {
			inbox
				.released(asset.hash)
				.then(() => this.#askAgain(asset))
				.catch(() => undefined);
			return null;
		}
		try {
			const offset = await inbox.received(asset);
			this.#wanted.set(asset.hash, offset);
			return offset;
		} catch {
			inbox.release(asset.hash);
			return null;
		}
	}

	/** Sends an asset the peer asked for; a hash already queued is not sent twice. */
	send(hash: string, offset: number): Promise<void> {
		if (this.#sending.has(hash)) {
			return Promise.resolve();
		}
		this.#sending.add(hash);
		return this.#sendLimit
			.run(() => this.#send(hash, offset))
			.finally(() => this.#sending.delete(hash));
	}

	/** Receives assets until the connection closes, then gives back what never came. Never rejects. */
	async receiveLoop(): Promise<void> {
		for (;;) {
			let recv: RecvStream;
			try {
				// biome-ignore lint/performance/noAwaitInLoops: streams are accepted one at a time; each is handled without waiting
				recv = await this.#link.acceptUni();
			} catch {
				break;
			}
			this.#receiveLimit.run(() => this.#receive(recv)).catch(() => undefined);
		}
		this.close();
	}

	/** Releases every asset asked for and not started, so another peer may send it. */
	close(): void {
		this.#closed = true;
		for (const hash of this.#wanted.keys()) {
			this.#store.inbox.release(hash);
		}
		this.#wanted.clear();
	}

	async #send(hash: string, offset: number): Promise<void> {
		const source = this.#store.openAsset(hash, offset);
		if (!source) {
			return;
		}
		const { asset, chunks } = source;
		const writer = new FrameWriter(await this.#link.openUni());
		await writer.send({ asset, offset, type: "asset-data" });
		let left = asset.size - offset;
		for await (const chunk of chunks) {
			// A file that grew under us is cut at its size; one that shrank ends short and is refused.
			const part = chunk.subarray(0, left);
			for (let at = 0; at < part.length; at += ASSET_CHUNK_BYTES) {
				// biome-ignore lint/performance/noAwaitInLoops: bytes go out in order, and waiting on each write is the backpressure
				await writer.raw(part.subarray(at, at + ASSET_CHUNK_BYTES));
			}
			left -= part.length;
			if (left === 0) {
				break;
			}
		}
		await writer.finish();
	}

	async #receive(recv: RecvStream): Promise<void> {
		const reader = new FrameReader(recv, MAX_SMALL_FRAME_BYTES, this.#stallMs);
		const header = await reader.next().catch(() => null);
		const asked =
			header?.type === "asset-data"
				? this.#wanted.get(header.asset.hash)
				: undefined;
		if (header?.type !== "asset-data" || asked !== header.offset) {
			recv.stop();
			return;
		}
		const { asset, offset } = header;
		this.#wanted.delete(asset.hash);
		let committed: boolean;
		try {
			await this.#copy(reader, asset, offset);
			committed = await this.#store.commitAsset(asset);
		} catch {
			recv.stop();
			return;
		} finally {
			this.#store.inbox.release(asset.hash);
		}
		if (!committed && offset > 0) {
			this.#askAgain(asset);
		}
	}

	/** Appends the bytes from `offset` to the end of the asset to its partial file. */
	async #copy(reader: FrameReader, asset: SyncAsset, offset: number) {
		const partial = await this.#store.inbox.append(asset.hash, offset);
		try {
			let received = offset;
			while (received < asset.size) {
				// biome-ignore lint/performance/noAwaitInLoops: bytes are appended in the order they arrive
				const chunk = await reader.chunk(
					Math.min(ASSET_CHUNK_BYTES, asset.size - received)
				);
				if (!chunk) {
					throw new Error("The asset ended early");
				}
				await partial.write(chunk);
				received += chunk.length;
			}
		} finally {
			await partial.close();
		}
		if ((await reader.chunk(1)) !== null) {
			// Longer than its size, so the bytes cannot be the asset asked for.
			await this.#store.inbox.discard(asset.hash);
			throw new Error("The asset is longer than its size");
		}
	}
}
