import type { TreeChangeEvent } from "@ground/core/model/events";
import type { PageEntry } from "@ground/core/model/page";
import type { FolderDocs } from "./folder-docs";
import { PageIndex } from "./folder-records";
import type { FolderState, PageRecord } from "./folder-state";

/** The disk is not as it was last seen: look at it again before anything is written. */
export class StaleDiskError extends Error {
	constructor(path: string) {
		super(`${path} changed on disk`);
		this.name = "StaleDiskError";
	}
}

/** The last that was known of a page that is gone. Sync only reads its id. */
const entryOf = (id: string, record: PageRecord | null): PageEntry => ({
	cover: null,
	created: new Date(0).toISOString(),
	favorite: false,
	icon: null,
	id,
	kind: record?.kind ?? "page",
	order: null,
	parentId: record?.parent ?? null,
	path: record?.path ?? "",
	template: false,
	title: record?.title ?? "",
	trashedAt: null,
	updated: new Date(0).toISOString(),
});

/** The pages of a folder: where each is on disk, in memory and in the state file alike. */
export class FolderPages {
	readonly docs: FolderDocs;
	readonly index = new PageIndex();
	/** Files that are left alone, by path, with the reason. */
	readonly problems = new Map<string, string>();
	readonly state: FolderState;
	/** Pages whose doc says more than their saved file, which both have to end up in. */
	readonly ahead: Set<string>;
	readonly #gone: Set<string>;
	readonly #kept: Set<string>;
	readonly #onTree: (event: TreeChangeEvent) => void;
	/** Pages that lie elsewhere until their parent arrives, by that parent. */
	readonly #waiting = new Map<string, Set<string>>();

	constructor(
		state: FolderState,
		docs: FolderDocs,
		onTree: (event: TreeChangeEvent) => void
	) {
		this.state = state;
		this.docs = docs;
		this.#onTree = onTree;
		this.#gone = new Set(state.gone());
		this.#kept = new Set(state.kept());
		this.ahead = new Set(state.ahead());
		this.reload();
	}

	/** Takes what is known from the state file again, after something went wrong halfway. */
	reload(): void {
		for (const id of this.index.ids()) {
			this.index.delete(id);
		}
		const records = this.state.records();
		for (const record of records) {
			this.index.set(record);
		}
		for (const record of records) {
			this.#awaitParent(record);
		}
	}

	isGone(id: string): boolean {
		return this.#gone.has(id);
	}

	/** An id nothing has or had. */
	isFree(id: string): boolean {
		return !(this.#gone.has(id) || this.index.get(id));
	}

	isKept(path: string): boolean {
		return this.#kept.has(path);
	}

	keep(path: string): void {
		this.#kept.add(path);
		this.state.keep(path);
	}

	/** Forgets kept files that are not there any more. */
	keepOnly(files: ReadonlyMap<string, unknown>): void {
		for (const path of this.#kept) {
			if (!files.has(path)) {
				this.#kept.delete(path);
				this.state.unkeep(path);
			}
		}
	}

	/** Saves a page with its doc, and has the pages that waited for it moved into its folder. */
	save(record: PageRecord, state: Uint8Array, ahead = false): void {
		this.state.save(record, state, ahead);
		if (ahead) {
			this.ahead.add(record.id);
		} else {
			this.ahead.delete(record.id);
		}
		this.index.set(record);
		this.#awaitParent(record);
	}

	/** Has the pages that waited for this one placed again. */
	arrived(id: string): void {
		const waiting = this.#waiting.get(id);
		this.#waiting.delete(id);
		for (const child of waiting ?? []) {
			if (this.index.get(child)) {
				this.docs.touch(child);
			}
		}
	}

	/** Saves new paths; the docs are as they were. */
	relocate(records: readonly PageRecord[]): void {
		this.state.together(() => {
			for (const record of records) {
				this.state.update(record);
			}
		});
		for (const record of records) {
			this.index.set(record);
		}
	}

	/** Forgets a deleted page for good. `discard` has its file put away. */
	remove(id: string, record: PageRecord | null, discard: boolean): void {
		this.state.together(() => {
			this.state.remove(id);
			if (record && discard) {
				this.state.addDiscard({ hash: record.hash, path: record.path });
			}
		});
		this.#gone.add(id);
		this.index.delete(id);
		this.ahead.delete(id);
		this.docs.forget(id);
		this.#onTree({ kind: "deleted", page: entryOf(id, record) });
	}

	/** Tells of every page that was ever deleted here, as sync may have stopped before it heard. */
	replayGone(listener: (event: TreeChangeEvent) => void): void {
		for (const id of this.#gone) {
			listener({ kind: "deleted", page: entryOf(id, null) });
		}
	}

	#awaitParent({ id, parent }: PageRecord): void {
		if (parent === null || this.index.get(parent) || this.isGone(parent)) {
			return;
		}
		const waiting = this.#waiting.get(parent) ?? new Set();
		waiting.add(id);
		this.#waiting.set(parent, waiting);
	}
}
