import { nameKey } from "@ground/core/files/names";
import {
	basename,
	isInTrash,
	NOTE_EXT,
	TRASH_DIR,
	untrashPath,
} from "@ground/core/files/paths";
import type { PageRecord } from "./folder-state";

/** The pages and folders on disk, by id and by path. Names compare as Windows and macOS do. */
export class PageIndex {
	readonly #byId = new Map<string, PageRecord>();
	readonly #byKey = new Map<string, PageRecord>();

	get size(): number {
		return this.#byId.size;
	}

	ids(): string[] {
		return [...this.#byId.keys()];
	}

	all(): PageRecord[] {
		return [...this.#byId.values()];
	}

	get(id: string): PageRecord | null {
		return this.#byId.get(id) ?? null;
	}

	/** The note or folder at a path. */
	at(path: string): PageRecord | null {
		return this.#byKey.get(nameKey(path)) ?? null;
	}

	/**
	 * The page or folder whose children lie in `dir`; null at the top level. In the trash, where a
	 * page can lie without its parent, that is the parent outside it.
	 */
	nodeAt(dir: string): PageRecord | null {
		if (dir === "" || dir === TRASH_DIR) {
			return null;
		}
		const note = this.at(`${dir}${NOTE_EXT}`);
		if (note) {
			return note;
		}
		const folder = this.at(dir);
		if (folder?.kind === "folder") {
			return folder;
		}
		return isInTrash(dir) ? this.nodeAt(untrashPath(dir)) : null;
	}

	set(record: PageRecord): void {
		this.delete(record.id);
		this.#byId.set(record.id, record);
		this.#byKey.set(nameKey(record.path), record);
	}

	delete(id: string): void {
		const record = this.#byId.get(id);
		if (!record) {
			return;
		}
		this.#byId.delete(id);
		const key = nameKey(record.path);
		// Another page may have taken its place already.
		if (this.#byKey.get(key) === record) {
			this.#byKey.delete(key);
		}
	}
}

/** A note file that is new, or not as it was. */
export interface FoundNote {
	hash: string;
	/** The `id:` in the file. */
	id: string | null;
	path: string;
	size: number;
}

export interface MatchedNotes<T extends FoundNote> {
	/** Pages whose file is nowhere. */
	lost: PageRecord[];
	/** Each file with the page it is; null for a new one. */
	pairs: { note: T; record: PageRecord | null }[];
}

const isSamePage = (note: FoundNote, record: PageRecord): boolean =>
	note.id !== null && (record.fileId === note.id || record.id === note.id);

/** The record that fits best: the same text first, then the same file name. */
const bestOf = (
	note: FoundNote,
	records: readonly PageRecord[]
): PageRecord | undefined => {
	const score = (record: PageRecord): number =>
		(record.hash === note.hash ? 2 : 0) +
		(basename(record.path) === basename(note.path) ? 1 : 0);
	return [...records].sort((left, right) => score(right) - score(left))[0];
};

/**
 * Says which page each changed or new file is. A file keeps being the page that was at its path,
 * unless its `id:` says it is another one. A file at a new path is a moved page when a page is
 * missing that has its id, or else exactly its text.
 */
export const matchNotes = <T extends FoundNote>(
	found: readonly T[],
	index: PageIndex,
	missing: readonly PageRecord[]
): MatchedNotes<T> => {
	const lost = new Map(missing.map((record) => [record.id, record]));
	const pairs: MatchedNotes<T>["pairs"] = [];
	const fresh: T[] = [];
	for (const note of found) {
		const here = index.at(note.path);
		const isOther =
			here !== null &&
			note.id !== null &&
			!isSamePage(note, here) &&
			(here.fileId !== null ||
				missing.some((record) => isSamePage(note, record)));
		if (here && here.kind !== "folder" && !isOther) {
			lost.delete(here.id);
			pairs.push({ note, record: here });
			continue;
		}
		if (here && here.kind !== "folder") {
			lost.set(here.id, here);
		}
		fresh.push(note);
	}
	const claim = (fits: (note: T, record: PageRecord) => boolean) => {
		for (const [at, note] of [...fresh.entries()].reverse()) {
			const record = bestOf(
				note,
				[...lost.values()].filter((other) => fits(note, other))
			);
			if (record) {
				lost.delete(record.id);
				pairs.push({ note, record });
				fresh.splice(at, 1);
			}
		}
	};
	claim(isSamePage);
	claim(
		(note, record) =>
			note.hash === record.hash &&
			(note.size > 0 || basename(note.path) === basename(record.path))
	);
	for (const note of fresh) {
		pairs.push({ note, record: null });
	}
	return { lost: [...lost.values()], pairs };
};
