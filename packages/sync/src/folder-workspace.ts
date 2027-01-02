import { type FSWatcher, watch } from "node:fs";
import { join } from "node:path";
import { CACHE_DIR, isInTrash, toPosix } from "@ground/core/files/paths";
import type { AssetMeta } from "@ground/core/model/asset";
import type {
	DocUpdateEvent,
	Origin,
	TreeChangeEvent,
	Unsubscribe,
} from "@ground/core/model/events";
import { type ReceivedAsset, StoreError } from "@ground/core/store/types";
import type { Doc } from "yjs";
import { prepareSyncDir } from "./files";
import { FolderAssets } from "./folder-assets";
import { FolderDisk, inOrder, type Walked } from "./folder-disk";
import { FolderDocs } from "./folder-docs";
import { FolderFlush } from "./folder-flush";
import { FolderPages } from "./folder-pages";
import { FolderScan, type ScanTiming } from "./folder-scan";
import { FolderState } from "./folder-state";
import type { SyncWorkspace } from "./store";

export interface FolderTiming extends ScanTiming {
	/** Pause between looks at the folder, as a watcher can miss something. */
	pollMs: number;
	/** How soon something that was held or half written is tried again. */
	retryMs: number;
	/** Changes this close together are taken as one. */
	settleMs: number;
}

const WATCHED_TIMING: FolderTiming = {
	goneMs: 400,
	pollMs: 30_000,
	retryMs: 3000,
	settleMs: 150,
	twinMs: 3000,
};
/** Linux has no watcher for a whole tree, so there the folder is looked at often. */
const UNWATCHED_POLL_MS = 4000;
/** Looking at a large folder takes at most this share of the time. */
const POLL_SHARE = 20;
const WATCH_SHARE = 3;
/** Looks in a row at a folder that changes under every one of them. */
const MAX_ROUNDS = 5;

export interface FolderWorkspaceOptions {
	/** The workspace folder. */
	root: string;
	/** Usually `<root>/.ground/sync`. */
	syncDir?: string;
	timing?: Partial<FolderTiming>;
	/** Look for changes in the folder on its own (default true); off, only `flush` does. */
	watch?: boolean;
}

export interface FolderStatus {
	/** Goes up when sync writes, moves or removes files, so an open app knows to read them again. */
	changes: number;
	/** The notes are not where they were, as with a drive that is away. Nothing syncs until they are back. */
	paused: boolean;
	/** Pages that are not in their files yet. */
	pending: number;
	/** Files that do not sync, with the reason. */
	problems: { path: string; reason: string }[];
}

/** How a round went: `stale` when the folder changed under it, `later` when something has to wait. */
type Outcome = "done" | "later" | "stale";

type Listeners<T> = Set<(event: T) => void>;

const subscribe = <T>(
	listeners: Listeners<T>,
	listener: (event: T) => void
): Unsubscribe => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

const emit = <T>(listeners: Listeners<T>, event: T): void => {
	for (const listener of listeners) {
		listener(event);
	}
};

/** Finds out how the writes ended that were going on when sync last stopped. */
const settleWrites = async (
	disk: FolderDisk,
	state: FolderState
): Promise<void> => {
	await inOrder(state.staged(), async ({ hash, id, path }) => {
		const file = await disk.read(path);
		state.settle(id, file?.hash === hash);
	});
};

/**
 * A folder of notes as sync sees it. The files stay the truth: what an app or a person changes in
 * them goes into the page's Yjs doc as the smallest change that explains it, and what peers change
 * in the docs is written back into the files. Nothing else has to run for it, so it works beside
 * Ground, Obsidian or any other editor.
 */
export class FolderWorkspace implements SyncWorkspace {
	readonly root: string;
	readonly #timing: FolderTiming;
	readonly #disk: FolderDisk;
	readonly #state: FolderState;
	readonly #docs: FolderDocs;
	readonly #pages: FolderPages;
	readonly #assets: FolderAssets;
	readonly #scan: FolderScan;
	readonly #flush: FolderFlush;
	readonly #updates: Listeners<DocUpdateEvent> = new Set();
	readonly #tree: Listeners<TreeChangeEvent> = new Set();
	readonly #assetAdded: Listeners<AssetMeta> = new Set();
	#failed: ReadonlyMap<string, string> = new Map();
	#paused: boolean;
	#closed: boolean;
	/** The folder has to be looked at, and not only written to. */
	#wantsScan: boolean;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#timerAt = 0;
	#tail: Promise<void> = Promise.resolve();
	#watcher: FSWatcher | null = null;
	readonly #watching: boolean;
	#scanMs = 0;

	private constructor(
		{ root, timing, watch: isWatched = true }: FolderWorkspaceOptions,
		syncDir: string,
		disk: FolderDisk,
		state: FolderState
	) {
		this.root = root;
		this.#timing = { ...WATCHED_TIMING, ...timing };
		this.#watching = isWatched;
		this.#paused = false;
		this.#closed = false;
		this.#wantsScan = true;
		this.#disk = disk;
		this.#state = state;
		this.#docs = new FolderDocs(
			state,
			(event) => emit(this.#updates, event),
			() => this.#soon(this.#timing.settleMs)
		);
		this.#pages = new FolderPages(state, this.#docs, (event) =>
			emit(this.#tree, event)
		);
		this.#assets = new FolderAssets(disk, state, syncDir, (asset) =>
			emit(this.#assetAdded, asset)
		);
		this.#scan = new FolderScan(disk, this.#pages, this.#timing);
		this.#flush = new FolderFlush(disk, this.#pages);
	}

	/**
	 * Opens a folder for sync and takes in what changed since the last time. Throws
	 * `FolderBusyError` when another program syncs it already.
	 */
	static async open(options: FolderWorkspaceOptions): Promise<FolderWorkspace> {
		const syncDir = options.syncDir ?? join(options.root, CACHE_DIR, "sync");
		const disk = new FolderDisk(options.root, syncDir);
		if (!(await disk.isDir(""))) {
			throw new StoreError("not-found", "The folder is not there");
		}
		await prepareSyncDir(syncDir);
		const state = FolderState.open(join(syncDir, "state.db"));
		try {
			await settleWrites(disk, state);
			const workspace = new FolderWorkspace(options, syncDir, disk, state);
			for (const id of workspace.#pages.ahead) {
				workspace.#docs.touch(id);
			}
			await workspace.#enqueue(() => workspace.#round());
			workspace.#watch();
			return workspace;
		} catch (error) {
			state.close();
			throw error;
		}
	}

	applyUpdate(docId: string, update: Uint8Array, origin: Origin): void {
		if (!this.#pages.isGone(docId)) {
			this.#docs.apply(docId, update, origin);
		}
	}

	getDoc(id: string): Doc {
		const doc = this.#docs.get(id);
		if (!doc) {
			throw new StoreError("not-found", `No page ${id}`);
		}
		return doc;
	}

	encodeState(docId: string, stateVector?: Uint8Array): Uint8Array {
		const state = this.#docs.encode(docId, stateVector);
		if (!state) {
			throw new StoreError("not-found", `No page ${docId}`);
		}
		return state;
	}

	listDocIds(): string[] {
		return [...new Set([...this.#pages.index.ids(), ...this.#docs.ids()])];
	}

	/** Forgets a page a peer deleted. Its file goes, unless somebody changed it here meanwhile. */
	deletePage(id: string): void {
		const record = this.#pages.index.get(id);
		if (!(record || this.#docs.has(id))) {
			throw new StoreError("not-found", `No page ${id}`);
		}
		this.#pages.remove(id, record, true);
		this.#soon(this.#timing.settleMs);
	}

	onUpdate(listener: (event: DocUpdateEvent) => void): Unsubscribe {
		return subscribe(this.#updates, listener);
	}

	/** Also tells of the pages that were deleted before, for a listener that missed it. */
	onTreeChange(listener: (event: TreeChangeEvent) => void): Unsubscribe {
		this.#pages.replayGone(listener);
		return subscribe(this.#tree, listener);
	}

	onAsset(listener: (asset: AssetMeta) => void): Unsubscribe {
		return subscribe(this.#assetAdded, listener);
	}

	listAssets(): AssetMeta[] {
		return this.#assets.list();
	}

	getAssetMeta(hash: string): AssetMeta | null {
		return this.#assets.get(hash);
	}

	putAssetFile(sourcePath: string, asset: ReceivedAsset): Promise<AssetMeta> {
		return this.#assets.put(sourcePath, asset);
	}

	status(): FolderStatus {
		const problems = new Map([...this.#pages.problems, ...this.#failed]);
		return {
			changes: this.#disk.changes,
			paused: this.#paused,
			pending: this.#docs.dirty().length,
			problems: [...problems].map(([path, reason]) => ({ path, reason })),
		};
	}

	/** Takes in every change in the folder and writes every change from peers, now. */
	flush(): Promise<void> {
		this.#wantsScan = true;
		return this.#enqueue(() => this.#round());
	}

	/** Writes what is left and lets go of the folder. Stop the sync engine first. */
	async close(): Promise<void> {
		if (this.#closed) {
			return;
		}
		this.#watcher?.close();
		if (this.#timer) {
			clearTimeout(this.#timer);
		}
		await this.#enqueue(() => this.#round()).catch(() => undefined);
		this.#closed = true;
		if (this.#timer) {
			clearTimeout(this.#timer);
		}
		await this.#assets.close();
		this.#state.close();
	}

	/** One thing at a time: nothing is written while the folder is being looked at. */
	#enqueue(work: () => Promise<void>): Promise<void> {
		const next = this.#tail.then(() => (this.#closed ? undefined : work()));
		this.#tail = next.catch(() => undefined);
		return next;
	}

	/** Takes in and writes changes until both sides agree, or something has to wait. */
	async #round(): Promise<void> {
		let outcome: Outcome = "stale";
		for (let round = 0; outcome === "stale" && round < MAX_ROUNDS; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each look starts from what the last one left
			outcome = await this.#once();
		}
		if (outcome !== "done") {
			this.#wantsScan = true;
			this.#soon(this.#timing.retryMs);
		}
	}

	/** Looks at the folder if need be, then writes. */
	async #once(): Promise<Outcome> {
		if (!this.#paused) {
			await this.#flush.discard();
		}
		let outcome: Outcome = "done";
		if (this.#wantsScan) {
			this.#wantsScan = false;
			const started = Date.now();
			const { again, paused, walked } = await this.#scan.run();
			this.#scanMs = Date.now() - started;
			this.#paused = paused;
			outcome = again ? "later" : "done";
			if (walked) {
				this.#lookAtAssets(walked);
			}
		}
		if (this.#paused) {
			return outcome;
		}
		const { failed, stale } = await this.#flush.run();
		this.#failed = failed;
		if (stale) {
			this.#wantsScan = true;
			return "stale";
		}
		return failed.size > 0 ? "later" : outcome;
	}

	/** Files can be large, so notes do not wait for them. */
	#lookAtAssets(walked: Walked): void {
		this.#assets
			.update(walked)
			.then((isSettled) => {
				if (!isSettled) {
					this.#wantsScan = true;
					this.#soon(this.#timing.retryMs);
				}
			})
			.catch(() => undefined);
	}

	/** Runs a round within `ms`, or sooner when one was due already. */
	#soon(ms: number): void {
		if (this.#closed || !this.#watching) {
			return;
		}
		const at = Date.now() + ms;
		if (this.#timer) {
			if (this.#timerAt <= at) {
				return;
			}
			clearTimeout(this.#timer);
		}
		this.#timerAt = at;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			this.#enqueue(() => this.#round())
				.catch(() => {
					this.#wantsScan = true;
					this.#soon(this.#timing.retryMs);
				})
				.finally(() => this.#pollLater());
		}, ms);
		this.#timer.unref();
	}

	/** Looks at the folder now and then, also when nothing said that it changed. */
	#pollLater(): void {
		const { pollMs } = this.#timing;
		const pause = this.#watcher ? pollMs : Math.min(pollMs, UNWATCHED_POLL_MS);
		if (!this.#timer) {
			this.#wantsScan = true;
			this.#soon(Math.max(pause, this.#scanMs * POLL_SHARE));
		}
	}

	#watch(): void {
		if (!this.#watching) {
			return;
		}
		if (process.platform !== "linux") {
			try {
				this.#watcher = watch(this.root, { recursive: true }, (_, name) =>
					this.#changed(name)
				);
				this.#watcher.on("error", () => {
					// The folder went away: the looks now and then notice when it is back.
					this.#watcher?.close();
					this.#watcher = null;
				});
			} catch {
				this.#watcher = null;
			}
		}
		this.#pollLater();
	}

	#changed(name: string | null): void {
		const top = name ? (toPosix(name).split("/")[0] ?? "") : "";
		if (top.startsWith(".") && !isInTrash(top)) {
			return;
		}
		this.#wantsScan = true;
		this.#soon(Math.max(this.#timing.settleMs, this.#scanMs * WATCH_SHARE));
	}
}
