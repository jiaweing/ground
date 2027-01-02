import {
	type DocUpdateEvent,
	ORIGIN_FILE,
	ORIGIN_LOCAL,
	type Origin,
} from "@ground/core/model/events";
import { createPageDoc } from "@ground/core/yjs/layout";
import {
	applyUpdate,
	type Doc,
	diffUpdate,
	encodeStateAsUpdate,
	encodeStateVector,
} from "yjs";
import type { FolderState } from "./folder-state";

/** Docs in memory that say no more than their files; over this many, the oldest go. */
const MAX_CLEAN_DOCS = 256;

interface LiveDoc {
	dirty: boolean;
	doc: Doc;
	/** Goes up with every change, so a write can tell whether the doc moved on meanwhile. */
	revision: number;
}

/** What a file's change did to its page's doc. */
export interface FileEdit<T> {
	result: T;
	/** The whole doc, for saving. */
	state: Uint8Array;
	/** Only the change, for the peers; null when there is none. */
	update: Uint8Array | null;
}

const newClientId = (): number =>
	crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;

/** The Yjs docs of a folder: on disk in its state file, in memory while they are in use. */
export class FolderDocs {
	readonly #state: FolderState;
	readonly #onUpdate: (event: DocUpdateEvent) => void;
	readonly #onDirty: () => void;
	readonly #live = new Map<string, LiveDoc>();
	/**
	 * Who made the changes read from files. Only docs loaded from the state file write with it, and
	 * they are saved before anybody sees the change, so no two changes ever get the same number.
	 */
	readonly #fileClient = newClientId();

	constructor(
		state: FolderState,
		onUpdate: (event: DocUpdateEvent) => void,
		onDirty: () => void
	) {
		this.#state = state;
		this.#onUpdate = onUpdate;
		this.#onDirty = onDirty;
	}

	/** Ids of the docs in memory. */
	ids(): string[] {
		return [...this.#live.keys()];
	}

	has(id: string): boolean {
		return this.#live.has(id);
	}

	/** Pages whose doc says more than their file. */
	dirty(): string[] {
		return [...this.#live].filter(([, { dirty }]) => dirty).map(([id]) => id);
	}

	isDirty(id: string): boolean {
		return this.#live.get(id)?.dirty === true;
	}

	revision(id: string): number {
		return this.#live.get(id)?.revision ?? -1;
	}

	/** The doc of a page, read from the state file when it is not in memory. */
	get(id: string): Doc | null {
		const live = this.#live.get(id);
		if (live) {
			this.#live.delete(id);
			this.#live.set(id, live);
			return live.doc;
		}
		const state = this.#state.stateOf(id);
		return state ? this.#open(id, state) : null;
	}

	apply(id: string, update: Uint8Array, origin: Origin): void {
		applyUpdate(this.get(id) ?? this.#open(id, null), update, origin);
	}

	encode(id: string, stateVector?: Uint8Array): Uint8Array | null {
		const live = this.#live.get(id);
		if (live) {
			return encodeStateAsUpdate(live.doc, stateVector);
		}
		const state = this.#state.stateOf(id);
		return state && stateVector ? diffUpdate(state, stateVector) : state;
	}

	/** Has a page's file written again. */
	touch(id: string): void {
		const live = this.get(id) ? this.#live.get(id) : undefined;
		if (live) {
			live.dirty = true;
			this.#onDirty();
		}
	}

	/** The file now says what the doc said at `revision`. */
	written(id: string, revision: number): void {
		const live = this.#live.get(id);
		if (live?.revision === revision) {
			live.dirty = false;
		}
	}

	forget(id: string): void {
		this.#live.delete(id);
	}

	/**
	 * Writes what a file says on top of what it said before, and not on top of what peers changed
	 * since, so that their changes are not taken for text the person deleted.
	 */
	fromFile<T>(id: string, write: (doc: Doc) => T): FileEdit<T> {
		const doc = createPageDoc(id);
		const before = this.#state.stateOf(id);
		if (before) {
			applyUpdate(doc, before);
		}
		doc.clientID = this.#fileClient;
		let changed = false;
		doc.on("update", () => {
			changed = true;
		});
		const vector = encodeStateVector(doc);
		const result = write(doc);
		const edit = {
			result,
			state: encodeStateAsUpdate(doc),
			update: changed ? encodeStateAsUpdate(doc, vector) : null,
		};
		doc.destroy();
		return edit;
	}

	/** Passes a saved change from a file on, to the doc in memory and to the listeners. */
	tell(id: string, update: Uint8Array): void {
		const live = this.#live.get(id);
		if (live) {
			applyUpdate(live.doc, update, ORIGIN_FILE);
		} else {
			this.#onUpdate({ docId: id, origin: ORIGIN_FILE, update });
		}
	}

	#open(id: string, state: Uint8Array | null): Doc {
		const doc = createPageDoc(id);
		if (state) {
			applyUpdate(doc, state);
		}
		const live: LiveDoc = { dirty: false, doc, revision: 0 };
		doc.on("update", (update: Uint8Array, origin: unknown) => {
			live.revision += 1;
			if (origin !== ORIGIN_FILE) {
				live.dirty = true;
				this.#onDirty();
			}
			this.#onUpdate({
				docId: id,
				origin: typeof origin === "string" ? origin : ORIGIN_LOCAL,
				update,
			});
		});
		this.#evict();
		this.#live.set(id, live);
		return doc;
	}

	#evict(): void {
		let over = this.#live.size - MAX_CLEAN_DOCS;
		for (const [id, { dirty }] of this.#live) {
			if (over <= 0) {
				return;
			}
			if (!dirty) {
				this.#live.delete(id);
				over -= 1;
			}
		}
	}
}
