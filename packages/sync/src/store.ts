import { createReadStream } from "node:fs";
import { join } from "node:path";
import { dirname } from "@ground/core/files/paths";
import { type AssetMeta, ATTACHMENTS_DIR } from "@ground/core/model/asset";
import {
	ORIGIN_LOCAL,
	type Origin,
	type Unsubscribe,
} from "@ground/core/model/events";
import { StoreError, type WorkspaceStore } from "@ground/core/store/types";
import { encodeStateVectorFromUpdate } from "yjs";
import { ownCopyOf, settleOnHost } from "./adopt";
import { AssetInbox } from "./asset-inbox";
import { ASSET_CHUNK_BYTES } from "./constants";
import type { Tombstone } from "./messages";
import {
	assetFolderSchema,
	type SyncAsset,
	syncAssetSchema,
	wireFileName,
} from "./schemas";
import { TombstoneBook } from "./tombstones";
import { type DocState, docStateOf } from "./ydoc";

/** The parts of core's workspace store that sync reads and writes. */
export type SyncWorkspace = Pick<
	WorkspaceStore,
	| "applyUpdate"
	| "deletePage"
	| "encodeState"
	| "getAssetMeta"
	| "getDoc"
	| "listAssets"
	| "listDocIds"
	| "onAsset"
	| "onTreeChange"
	| "onUpdate"
	| "putAssetFile"
	| "root"
>;

export type StoreEvent =
	| { kind: "update"; docId: string; update: Uint8Array; origin: Origin }
	| { kind: "delete"; docId: string; deletedAt: number; origin: Origin }
	| { kind: "asset"; asset: SyncAsset };

/** An asset's bytes from an offset, read in pieces so a large one is never held whole. */
export interface AssetSource {
	asset: SyncAsset;
	chunks: AsyncIterable<Uint8Array>;
}

/** What sync sends about an asset, or null for one too large to send; an odd name is made safe, never skipped. */
const toSyncAsset = (meta: AssetMeta): SyncAsset | null => {
	const folder = dirname(meta.path);
	const elsewhere =
		folder !== ATTACHMENTS_DIR && assetFolderSchema.safeParse(folder).success;
	const parsed = syncAssetSchema.safeParse({
		...(elsewhere && { folder }),
		hash: meta.hash,
		name: wireFileName(meta.name),
		size: meta.size,
	});
	return parsed.success ? parsed.data : null;
};

const isNotFound = (error: unknown) =>
	error instanceof StoreError && error.code === "not-found";

/**
 * Sync's view of the workspace, on top of core's store. Yjs docs and assets come from core, and
 * sync adds what core does not keep, the tombstones of deleted pages and partly received assets.
 * Every write passes the session's origin, so its events are never echoed to the peer they came
 * from.
 */
export class SyncStore {
	readonly #workspace: SyncWorkspace;
	readonly #tombstones: TombstoneBook;
	readonly inbox: AssetInbox;
	readonly #listeners = new Set<(event: StoreEvent) => void>();
	readonly #unsubscribe: Unsubscribe[];

	private constructor(
		workspace: SyncWorkspace,
		tombstones: TombstoneBook,
		syncDir: string
	) {
		this.#workspace = workspace;
		this.#tombstones = tombstones;
		this.inbox = new AssetInbox(syncDir);
		this.#unsubscribe = [
			workspace.onUpdate(({ docId, origin, update }) => {
				if (!tombstones.has(docId)) {
					this.#emit({ docId, kind: "update", origin, update });
				}
			}),
			workspace.onTreeChange((event) => {
				if (event.kind === "deleted") {
					this.#deletedHere(event.page.id);
				}
			}),
			workspace.onAsset((meta) => {
				const asset = toSyncAsset(meta);
				if (asset) {
					this.#emit({ asset, kind: "asset" });
				}
			}),
		];
	}

	static async open(
		workspace: SyncWorkspace,
		syncDir: string
	): Promise<SyncStore> {
		return new SyncStore(workspace, await TombstoneBook.open(syncDir), syncDir);
	}

	/** Ids of every page and database doc that is not deleted. */
	listDocIds(): string[] {
		return this.#workspace
			.listDocIds()
			.filter((docId) => !this.#tombstones.has(docId));
	}

	docState(docId: string): DocState {
		return docStateOf(this.#workspace.getDoc(docId));
	}

	/** The diff a peer at `stateVector` lacks, or the whole doc without one. */
	encodeDiff(docId: string, stateVector?: Uint8Array): Uint8Array {
		return this.#workspace.encodeState(docId, stateVector);
	}

	/** Core creates the doc when it does not exist yet. */
	applyUpdate(docId: string, update: Uint8Array, origin: Origin): void {
		this.#workspace.applyUpdate(docId, update, origin);
	}

	/**
	 * Takes the host's full state for a doc with an unrelated history (see `settleOnHost`) and
	 * returns what the host now lacks, for the session to send back. The rewrite is made under
	 * the session's origin, so the live stream does not carry it.
	 */
	adoptDoc(docId: string, hostState: Uint8Array, origin: Origin): Uint8Array {
		const own = ownCopyOf(this.#workspace.getDoc(docId));
		this.#workspace.applyUpdate(docId, hostState, origin);
		settleOnHost(this.#workspace.getDoc(docId), hostState, own, origin);
		return this.#workspace.encodeState(
			docId,
			encodeStateVectorFromUpdate(hostState)
		);
	}

	isDeleted(docId: string): boolean {
		return this.#tombstones.has(docId);
	}

	listTombstones(): Tombstone[] {
		return this.#tombstones.list();
	}

	/** Deletes a page a peer deleted. A no-op when it is already gone. */
	async deleteDoc(
		docId: string,
		deletedAt: number,
		origin: Origin
	): Promise<void> {
		if (this.#tombstones.has(docId)) {
			return;
		}
		// Recorded first, so the tree event the delete raises is known as this one.
		await this.#tombstones.add({ deletedAt, docId });
		try {
			this.#workspace.deletePage(docId);
		} catch (error) {
			if (!isNotFound(error)) {
				throw error;
			}
		}
		this.#emit({ deletedAt, docId, kind: "delete", origin });
	}

	listAssets(): SyncAsset[] {
		return this.#workspace
			.listAssets()
			.map(toSyncAsset)
			.filter((asset): asset is SyncAsset => asset !== null);
	}

	hasAsset(hash: string): boolean {
		return this.#workspace.getAssetMeta(hash) !== null;
	}

	/** The asset's bytes from `offset` on, or null when it is not here. */
	openAsset(hash: string, offset: number): AssetSource | null {
		const meta = this.#workspace.getAssetMeta(hash);
		const asset = meta ? toSyncAsset(meta) : null;
		if (!(meta && asset) || offset > asset.size) {
			return null;
		}
		const chunks = createReadStream(join(this.#workspace.root, meta.path), {
			highWaterMark: ASSET_CHUNK_BYTES,
			start: offset,
		});
		return { asset, chunks };
	}

	/**
	 * Moves a fully received asset into the workspace, to the folder it has on the other device. The
	 * partial file is checked against the size and hash, then moved, so the asset is never held in
	 * memory whole. False when it does not match; the file is dropped.
	 */
	async commitAsset(asset: SyncAsset): Promise<boolean> {
		const path = await this.inbox.complete(asset);
		if (!path) {
			return false;
		}
		if (!this.hasAsset(asset.hash)) {
			await this.#workspace.putAssetFile(path, asset);
		}
		await this.inbox.discard(asset.hash);
		return true;
	}

	subscribe(listener: (event: StoreEvent) => void): Unsubscribe {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	close(): void {
		for (const unsubscribe of this.#unsubscribe) {
			unsubscribe();
		}
		this.#listeners.clear();
	}

	/** A page deleted on this device. Remember it and tell the peers. */
	#deletedHere(docId: string): void {
		if (this.#tombstones.has(docId)) {
			return;
		}
		const deletedAt = Date.now();
		// Takes effect at once; a failed write is retried with the next tombstone's.
		this.#tombstones.add({ deletedAt, docId }).catch(() => undefined);
		this.#emit({ deletedAt, docId, kind: "delete", origin: ORIGIN_LOCAL });
	}

	#emit(event: StoreEvent): void {
		for (const listener of this.#listeners) {
			listener(event);
		}
	}
}
