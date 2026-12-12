import { type Origin, syncOrigin } from "@ground/core/model/events";
import { AssetTransfer } from "./asset-transfer";
import { withTimeout } from "./async";
import { constantTimeEqual } from "./bytes";
import {
	CloseCode,
	MANIFEST_BATCH,
	MAX_FRAME_BYTES,
	PROTOCOL_VERSION,
	type SyncTiming,
} from "./constants";
import { FrameReader, FrameWriter } from "./framing";
import type { DocEntry, Message, MessageOf } from "./messages";
import type { PeerRole } from "./peers";
import type { SyncAsset } from "./schemas";
import type { StoreEvent, SyncStore } from "./store";
import type { BiStream, Link } from "./transport";
import {
	historiesUnrelated,
	isWellFormedUpdate,
	stateVectorCovers,
} from "./ydoc";

/** How long `unpair` waits for the peer to read it before closing. */
const UNPAIR_LINGER_MS = 2000;

export interface SessionContext {
	deviceName: () => string;
	/** Every message from the peer; `name` is set from its hello. */
	onActivity: (name?: string) => void;
	/** The peer said it removed this device. */
	onUnpaired: () => void;
	/** What the peer is to this device; decides who adopts whose doc when histories are unrelated. */
	peerRole: () => PeerRole | undefined;
	store: SyncStore;
	timing: SyncTiming;
}

/** A protocol violation: the session closes with `CloseCode.protocol`. */
class ProtocolError extends Error {}

const chunked = <T>(items: T[]): T[][] => {
	const batches: T[][] = [];
	for (let i = 0; i < items.length; i += MANIFEST_BATCH) {
		batches.push(items.slice(i, i + MANIFEST_BATCH));
	}
	return batches;
};

/**
 * One sync connection with a paired peer. Each side sends hello, its tombstones, a manifest of
 * its docs (state vector and delete-set digest) and its asset list, then sends what the peer's
 * manifest shows it lacks, and from then on streams live changes. Store events that arrive while
 * the manifest is being sent are held and sent after it, so the peer always reads the manifest
 * first and no change made during the exchange is lost.
 */
export class PeerSession {
	readonly peerId: string;
	/** The id of the side that dialed; of two connections between a pair, the lower dialer id wins. */
	readonly dialerId: string;
	readonly origin: Origin;
	readonly #link: Link;
	readonly #ctx: SessionContext;
	readonly #assets: AssetTransfer;
	readonly #dialed: boolean;
	#writer: FrameWriter | null = null;
	/** Store events from before the manifest went out; null once it has. */
	#held: StoreEvent[] | null = [];
	/** Set in the constructor, so the type stays `boolean` rather than the literal `false`. */
	#closed: boolean;
	#lastHeard = Date.now();
	readonly #peerTombstones = new Set<string>();
	readonly #peerDocs = new Set<string>();
	/** Unrelated history and the peer is our host: its full state is on the way, drop its updates until then. */
	readonly #awaitingFull = new Set<string>();
	/** Unrelated history and the peer joined us: ignore its updates until it asks for our full state. */
	readonly #heldFromPeer = new Set<string>();

	constructor(
		link: Link,
		selfId: string,
		dialed: boolean,
		ctx: SessionContext
	) {
		this.#link = link;
		this.#closed = false;
		this.#ctx = ctx;
		this.#dialed = dialed;
		this.peerId = link.remoteId;
		this.dialerId = dialed ? selfId : link.remoteId;
		this.origin = syncOrigin(link.remoteId);
		this.#assets = new AssetTransfer(link, ctx.store, (asset) => {
			this.#requestAsset(asset).catch(() => undefined);
		});
	}

	get closed(): boolean {
		return this.#closed;
	}

	/** Runs until the connection ends. Never rejects. */
	async run(): Promise<void> {
		const { timing } = this.#ctx;
		const ping = setInterval(() => this.#keepAlive(), timing.pingIntervalMs);
		try {
			const bi: BiStream = await withTimeout(
				this.#dialed ? this.#link.openBi() : this.#link.acceptBi(),
				timing.handshakeMs,
				"No control stream"
			);
			const reader = new FrameReader(bi.recv, MAX_FRAME_BYTES);
			this.#writer = new FrameWriter(bi.send);
			this.#send({
				deviceName: this.#ctx.deviceName(),
				type: "hello",
				version: PROTOCOL_VERSION,
			});
			const hello = await withTimeout(
				reader.next(),
				timing.handshakeMs,
				"No hello"
			);
			if (hello?.type !== "hello" || hello.version !== PROTOCOL_VERSION) {
				throw new ProtocolError("Expected a hello of this protocol version");
			}
			this.#ctx.onActivity(hello.deviceName);
			this.#assets.receiveLoop().catch(() => undefined);
			this.#sendManifest();
			await this.#readLoop(reader);
			this.close(CloseCode.normal, "session ended");
		} catch (error) {
			this.close(
				error instanceof ProtocolError ? CloseCode.protocol : CloseCode.normal,
				"session ended"
			);
		} finally {
			clearInterval(ping);
		}
	}

	/** Forwards a store event unless it came from this peer. */
	sendLive(event: StoreEvent): void {
		if (
			this.#closed ||
			(event.kind !== "asset" && event.origin === this.origin)
		) {
			return;
		}
		if (this.#held) {
			this.#held.push(event);
			return;
		}
		switch (event.kind) {
			case "update":
				if (!this.#awaitingFull.has(event.docId)) {
					this.#send({
						docId: event.docId,
						type: "update",
						update: event.update,
					});
				}
				return;
			case "delete":
				this.#awaitingFull.delete(event.docId);
				this.#send({
					deletedAt: event.deletedAt,
					docId: event.docId,
					type: "delete",
				});
				return;
			case "asset":
				this.#send({ asset: event.asset, type: "asset-have" });
				return;
			default:
				throw new Error(`Unknown store event ${event satisfies never}`);
		}
	}

	/** Tells the peer it was removed, waits briefly for it to hang up, then closes. */
	async unpair(): Promise<void> {
		this.#send({ type: "unpair" });
		await this.#writer?.finish().catch(() => undefined);
		await withTimeout(this.#link.closed(), UNPAIR_LINGER_MS, "linger").catch(
			() => undefined
		);
		this.close(CloseCode.unpaired, "unpaired");
	}

	close(code: number, reason: string): void {
		if (this.#closed) {
			return;
		}
		this.#closed = true;
		this.#assets.close();
		this.#link.close(code, reason);
	}

	/**
	 * Queues a frame without waiting for the network. The read loop must never wait on a write:
	 * both sides send manifests and diffs at once, and flow control would deadlock them.
	 */
	#send(message: Message): void {
		if (!this.#writer || this.#closed) {
			return;
		}
		this.#writer
			.send(message)
			.catch(() => this.close(CloseCode.normal, "write failed"));
	}

	#keepAlive(): void {
		if (Date.now() - this.#lastHeard > this.#ctx.timing.idleTimeoutMs) {
			this.close(CloseCode.normal, "peer went quiet");
			return;
		}
		this.#send({ type: "ping" });
	}

	#sendManifest(): void {
		const { store } = this.#ctx;
		for (const entries of chunked(store.listTombstones())) {
			this.#send({ entries, type: "tombstones" });
		}
		const docBatches = chunked(store.listDocIds());
		for (const [index, batch] of (docBatches.length
			? docBatches
			: [[]]
		).entries()) {
			const entries: DocEntry[] = batch.map((docId) => ({
				docId,
				...store.docState(docId),
			}));
			this.#send({
				done: index >= docBatches.length - 1,
				entries,
				type: "docs",
			});
		}
		const assetBatches = chunked(store.listAssets());
		for (const [index, entries] of (assetBatches.length
			? assetBatches
			: [[]]
		).entries()) {
			this.#send({
				done: index >= assetBatches.length - 1,
				entries,
				type: "assets",
			});
		}
		const held = this.#held ?? [];
		this.#held = null;
		for (const event of held) {
			this.sendLive(event);
		}
	}

	async #readLoop(reader: FrameReader): Promise<void> {
		for (;;) {
			// biome-ignore lint/performance/noAwaitInLoops: messages are handled in the order the peer sent them
			const message = await reader.next();
			if (!message || this.#closed) {
				return;
			}
			this.#lastHeard = Date.now();
			this.#ctx.onActivity();
			await this.#handle(message);
		}
	}

	async #handle(m: Message): Promise<void> {
		switch (m.type) {
			case "tombstones":
				for (const t of m.entries) {
					// biome-ignore lint/performance/noAwaitInLoops: each delete is saved to the tombstone file before the next
					await this.#applyDelete(t.docId, t.deletedAt);
				}
				return;
			case "docs":
				this.#handleDocs(m.entries, m.done);
				return;
			case "assets":
				for (const asset of m.entries) {
					// biome-ignore lint/performance/noAwaitInLoops: claims assets in manifest order, one inbox check at a time
					await this.#requestAsset(asset);
				}
				return;
			case "asset-have":
				await this.#requestAsset(m.asset);
				return;
			case "asset-want":
				this.#assets.send(m.hash, m.offset).catch(() => undefined);
				return;
			case "update":
				this.#applyUpdate(m);
				return;
			case "want-full":
				this.#sendFull(m.docId);
				return;
			case "full":
				this.#adopt(m);
				return;
			case "delete":
				await this.#applyDelete(m.docId, m.deletedAt);
				return;
			case "ping":
				return;
			case "unpair":
				this.#ctx.onUnpaired();
				this.close(CloseCode.normal, "unpaired by peer");
				return;
			default:
				throw new ProtocolError(`Unexpected ${m.type} on a sync stream`);
		}
	}

	#applyUpdate(m: MessageOf<"update">): void {
		if (!isWellFormedUpdate(m.update)) {
			throw new ProtocolError("Malformed Yjs update");
		}
		const skip =
			this.#awaitingFull.has(m.docId) ||
			this.#heldFromPeer.has(m.docId) ||
			this.#ctx.store.isDeleted(m.docId);
		if (!skip) {
			this.#ctx.store.applyUpdate(m.docId, m.update, this.origin);
		}
	}

	#sendFull(docId: string): void {
		this.#heldFromPeer.delete(docId);
		if (!this.#ctx.store.isDeleted(docId)) {
			const update = this.#ctx.store.encodeDiff(docId);
			this.#send({ docId, type: "full", update });
		}
	}

	/**
	 * Takes the host's full state for a doc this side asked for, then sends the host what the
	 * settled doc adds. Any other `full` is ignored.
	 */
	#adopt(m: MessageOf<"full">): void {
		if (!isWellFormedUpdate(m.update)) {
			throw new ProtocolError("Malformed Yjs update");
		}
		if (
			this.#awaitingFull.delete(m.docId) &&
			!this.#ctx.store.isDeleted(m.docId)
		) {
			const update = this.#ctx.store.adoptDoc(m.docId, m.update, this.origin);
			this.#send({ docId: m.docId, type: "update", update });
		}
	}

	async #applyDelete(docId: string, deletedAt: number): Promise<void> {
		this.#peerTombstones.add(docId);
		this.#awaitingFull.delete(docId);
		this.#heldFromPeer.delete(docId);
		await this.#ctx.store.deleteDoc(docId, deletedAt, this.origin);
	}

	async #requestAsset(asset: SyncAsset): Promise<void> {
		const offset = await this.#assets.request(asset);
		if (offset !== null) {
			this.#send({ hash: asset.hash, offset, type: "asset-want" });
		}
	}

	#handleDocs(entries: DocEntry[], done: boolean): void {
		const { store } = this.#ctx;
		const localIds = new Set(store.listDocIds());
		for (const entry of entries) {
			this.#peerDocs.add(entry.docId);
			if (localIds.has(entry.docId)) {
				this.#reconcile(entry);
			}
		}
		if (!done) {
			return;
		}
		// Docs the peer has never seen go whole.
		for (const docId of localIds) {
			const known =
				this.#peerDocs.has(docId) || this.#peerTombstones.has(docId);
			if (!known) {
				this.#send({ docId, type: "update", update: store.encodeDiff(docId) });
			}
		}
	}

	/** Sends the peer what it lacks of one doc, or settles unrelated histories. */
	#reconcile(entry: DocEntry): void {
		const { store } = this.#ctx;
		const local = store.docState(entry.docId);
		const role = this.#ctx.peerRole();
		if (role && historiesUnrelated(entry.stateVector, local.stateVector)) {
			// The same page imported on both devices before pairing: the joiner takes the host's.
			if (role === "host") {
				this.#awaitingFull.add(entry.docId);
				this.#send({ docId: entry.docId, type: "want-full" });
			} else {
				this.#heldFromPeer.add(entry.docId);
			}
			return;
		}
		const peerHasAll =
			stateVectorCovers(entry.stateVector, local.stateVector) &&
			constantTimeEqual(entry.deleteSetDigest, local.deleteSetDigest);
		if (!peerHasAll) {
			const update = store.encodeDiff(entry.docId, entry.stateVector);
			this.#send({ docId: entry.docId, type: "update", update });
		}
	}
}
