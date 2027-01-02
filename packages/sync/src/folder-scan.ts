import { nameKey } from "@ground/core/files/names";
import {
	childrenDirOf,
	dirname,
	isInTrash,
	isNotePath,
	NOTE_EXT,
	stemOf,
	TRASH_DIR,
} from "@ground/core/files/paths";
import { ORIGIN_LOCAL } from "@ground/core/model/events";
import { isValidId, newId } from "@ground/core/model/ids";
import { createPageDoc, readMeta, writeMeta } from "@ground/core/yjs/layout";
import { sleep } from "bun";
import type { Doc } from "yjs";
import { ownCopyOf, settleOnHost } from "./adopt";
import { blake3Hex, utf8 } from "./bytes";
import {
	type FileStat,
	type FolderDisk,
	inOrder,
	type Walked,
} from "./folder-disk";
import {
	folderIntoDoc,
	isoOf,
	MAX_NOTE_BYTES,
	type NotePlace,
	noteIntoDoc,
	noteText,
} from "./folder-page";
import type { FolderPages } from "./folder-pages";
import { type FoundNote, matchNotes } from "./folder-records";
import type { PageRecord } from "./folder-state";

/** Pages saved in one go; in between, sync and the app get their turn. */
const CHUNK = 100;
/** With this many pages known and no note in sight, the drive is more likely away than emptied. */
const MANY_PAGES = 3;
/** A name many folders have by chance, which says nothing about being the same page. */
const UNTITLED_NAME = /^untitled(?: \d+)?$/i;
const ID_LENGTH = 24;
/** An emptied file this fresh is most likely being written again. */
const EMPTIED_MS = 1000;

export interface ScanTiming {
	/** How long a file has to be away before its page counts as deleted. */
	goneMs: number;
	/** How long two files with one id have to lie still before one counts as a copy. */
	twinMs: number;
}

export interface ScanResult {
	/** Something was being written or moved: look again soon. */
	again: boolean;
	/** The notes are not there at all: nothing may be deleted or written. */
	paused: boolean;
	walked: Walked | null;
}

interface ReadNote extends FoundNote {
	stat: FileStat;
	text: string;
}

/** A page whose doc has to hear what changed on disk. */
interface Job {
	/** The page as it was; null for a new one. */
	former: PageRecord | null;
	stat: FileStat;
	/** The note's new text; null when only its place changed. */
	text: string | null;
}

/** The same id on every device for the same path, so two copies of a folder become one. */
const idForPath = (prefix: string, path: string): string =>
	`${prefix}${blake3Hex(utf8(nameKey(path))).slice(0, ID_LENGTH)}`;

/** Every folder above a path, from the top; the trash itself is none. */
const dirsAbove = (path: string): string[] => {
	const parts = dirname(path).split("/");
	return parts
		.map((_, index) => parts.slice(0, index + 1).join("/"))
		.filter((dir) => dir !== "" && dir !== TRASH_DIR);
};

const isUntouched = (record: PageRecord, { mtime, size }: FileStat): boolean =>
	record.mtime === mtime && record.size === size;

/** A note that just lost all its text is most likely being written again. */
const isEmptied = (record: PageRecord, { mtime, size }: FileStat): boolean =>
	size === 0 && record.size > 0 && Date.now() - mtime < EMPTIED_MS;

/** In a folder that could not be read, so nothing is known of it. */
const isHidden = (path: string, { unreadable }: Walked): boolean =>
	unreadable.some((dir) => path.startsWith(`${dir}/`));

const depthOf = (path: string): number => path.split("/").length;

/** Brings what changed in the folder into the docs of its pages. */
export class FolderScan {
	readonly #disk: FolderDisk;
	readonly #pages: FolderPages;
	readonly #timing: ScanTiming;
	/** No page was ever known here: ids come from the paths. */
	#isFirst: boolean;
	#twins = { key: "", since: 0 };

	constructor(disk: FolderDisk, pages: FolderPages, timing: ScanTiming) {
		this.#disk = disk;
		this.#pages = pages;
		this.#timing = timing;
		this.#isFirst = pages.index.size === 0;
	}

	async run(): Promise<ScanResult> {
		const walked = await this.#disk.walk();
		if (!walked || this.#looksAway(walked)) {
			return { again: false, paused: true, walked: null };
		}
		this.#pages.keepOnly(walked.files);
		const notes = this.#notesIn(walked);
		const { found, unsettled } = await this.#read(walked, notes);
		const missing = this.#missing(walked);
		const { lost, pairs } = matchNotes(found, this.#pages.index, missing);
		const away = this.#missingFolders(walked);
		const moved = [...missing, ...away];
		if (
			(moved.length > 0 || this.#hasLookalike(pairs)) &&
			!(await this.#isStill(moved, walked))
		) {
			return { again: true, paused: false, walked };
		}
		const twins = this.#twinsIn(pairs);
		const settled = pairs.filter(({ note }) => !twins.has(note.path));
		try {
			const jobs = this.#assign(settled, lost);
			const goneFolders = this.#folders(walked, away, jobs);
			this.#parents(walked, jobs);
			// First what is gone, so its name is free on the other devices for what takes its place.
			this.#drop([...lost, ...goneFolders]);
			await this.#apply(jobs);
		} catch (error) {
			this.#pages.reload();
			throw error;
		}
		this.#isFirst = false;
		return { again: unsettled || twins.size > 0, paused: false, walked };
	}

	#looksAway(walked: Walked): boolean {
		const notes = this.#pages.index.all().filter((page) => page.hash !== "");
		return (
			notes.length >= MANY_PAGES && ![...walked.files.keys()].some(isNotePath)
		);
	}

	/** The notes to keep in step, without those that cannot be. Fills in the problems anew. */
	#notesIn({ files }: Walked): string[] {
		const { index, problems } = this.#pages;
		problems.clear();
		const byKey = new Map<string, string>();
		for (const path of [...files.keys()].sort()) {
			if (!isNotePath(path) || this.#pages.isKept(path)) {
				continue;
			}
			const key = nameKey(path);
			const twin = byKey.get(key);
			const isKnown = index.at(path)?.path === path;
			if (twin !== undefined) {
				problems.set(
					isKnown ? twin : path,
					"Another file here has the same name in other letters"
				);
			}
			if (twin === undefined || isKnown) {
				byKey.set(key, path);
			}
		}
		return [...byKey.values()];
	}

	/** Reads the notes that are new or changed. */
	async #read({ files }: Walked, notes: readonly string[]) {
		const { index } = this.#pages;
		const found: ReadNote[] = [];
		const touched: PageRecord[] = [];
		let unsettled = false;
		await inOrder(notes, async (path) => {
			const seen = files.get(path);
			const known = index.at(path);
			const record = known?.path === path ? known : null;
			if (!seen || (record && isUntouched(record, seen))) {
				return;
			}
			const note = await this.#readNote(path, seen, record);
			if (note === "unsettled") {
				unsettled = true;
			} else if (note && record?.hash === note.hash) {
				touched.push({ ...record, mtime: note.stat.mtime, size: note.size });
			} else if (note) {
				found.push(note);
			}
		});
		// A page deleted while its file was read stays deleted.
		this.#pages.relocate(touched.filter(({ id }) => index.get(id)));
		return { found, unsettled };
	}

	/** One note; null when it cannot be read as one, which is then among the problems. */
	async #readNote(
		path: string,
		seen: FileStat,
		record: PageRecord | null
	): Promise<ReadNote | "unsettled" | null> {
		const { problems } = this.#pages;
		if (seen.size > MAX_NOTE_BYTES) {
			problems.set(path, "This note is too large to sync");
			return null;
		}
		const read = await this.#disk.read(path).catch(() => undefined);
		if (read === undefined) {
			problems.set(path, "This file cannot be read");
			return null;
		}
		if (!read || (record && isEmptied(record, read.stat))) {
			return "unsettled";
		}
		const { bytes, hash, stat } = read;
		const note = noteText(bytes);
		if ("problem" in note) {
			problems.set(path, note.problem);
			return null;
		}
		const id = isValidId(note.id) ? note.id : null;
		return { hash, id, path, size: stat.size, stat, text: note.text };
	}

	/** Pages whose file is not where it was. */
	#missing(walked: Walked): PageRecord[] {
		const present = new Set([...walked.files.keys()].map(nameKey));
		return this.#pages.index
			.all()
			.filter(
				({ kind, path }) =>
					kind !== "folder" &&
					!present.has(nameKey(path)) &&
					!isHidden(path, walked)
			);
	}

	#missingFolders(walked: Walked): PageRecord[] {
		const present = new Set([...walked.dirs].map(nameKey));
		return this.#pages.index
			.all()
			.filter(
				({ kind, path }) =>
					kind === "folder" &&
					!present.has(nameKey(path)) &&
					!isHidden(path, walked)
			);
	}

	/** A new note with the text of a page that is still where it was: a copy, or half of a move. */
	#hasLookalike(
		pairs: readonly { note: ReadNote; record: PageRecord | null }[]
	): boolean {
		const fresh = pairs.filter(
			({ note, record }) => record === null && note.size > 0
		);
		if (fresh.length === 0) {
			return false;
		}
		const known = new Set(this.#pages.index.all().map(({ hash }) => hash));
		return fresh.some(({ note }) => known.has(note.hash));
	}

	/**
	 * Looks a second time a little later: a program that saves a note can take the old file away
	 * first, and a note and the folder of its subpages move one after the other.
	 */
	async #isStill(
		moved: readonly PageRecord[],
		first: Walked
	): Promise<boolean> {
		await sleep(this.#timing.goneMs);
		const second = await this.#disk.walk();
		if (!second) {
			return false;
		}
		const notesOf = ({ files }: Walked) => [...files.keys()].filter(isNotePath);
		const cameBack = ({ path }: PageRecord) =>
			!(first.files.has(path) || first.dirs.has(path)) &&
			(second.files.has(path) || second.dirs.has(path));
		return (
			notesOf(second).every((path) => first.files.has(path)) &&
			notesOf(first).every((path) => second.files.has(path)) &&
			!moved.some(cameBack)
		);
	}

	/**
	 * New files with the id of a page that is still where it was. The app moves a folder by copying
	 * it and removing the old one, so they only count as copies once nothing moves any more.
	 */
	#twinsIn(
		pairs: readonly { note: ReadNote; record: PageRecord | null }[]
	): Set<string> {
		const paths = pairs
			.filter(
				({ note, record }) =>
					record === null &&
					note.id !== null &&
					this.#pages.index.get(note.id) !== null
			)
			.map(({ note }) => note.path);
		const key = paths.sort().join("\n");
		if (key !== this.#twins.key) {
			this.#twins = { key, since: Date.now() };
		}
		const isStill = Date.now() - this.#twins.since >= this.#timing.twinMs;
		return new Set(isStill ? [] : paths);
	}

	/** Says which page each file is, and puts them all where they are now. */
	#assign(
		pairs: readonly { note: ReadNote; record: PageRecord | null }[],
		lost: readonly PageRecord[]
	): Map<string, Job> {
		const { index } = this.#pages;
		const jobs = new Map<string, Job>();
		for (const { id } of lost) {
			index.delete(id);
		}
		for (const { note, record } of pairs) {
			const former = record ?? this.#folderBeside(note);
			const id = former?.id ?? this.#newIdFor(note);
			jobs.set(id, {
				former,
				stat: note.stat,
				text: former?.hash === note.hash ? null : note.text,
			});
			index.set({
				dirNode: former?.dirNode ?? null,
				fileId: note.id,
				hash: note.hash,
				id,
				kind: former?.kind === "database" ? "database" : "page",
				mtime: note.stat.mtime,
				parent: former?.parent ?? null,
				path: note.path,
				size: note.size,
				title: former?.title ?? "",
			});
		}
		return jobs;
	}

	/** A note made for a folder, without an id of its own, turns that folder into a page. */
	#folderBeside({ id, path }: ReadNote): PageRecord | null {
		const folder = this.#pages.index.at(childrenDirOf(path));
		return id === null && folder?.kind === "folder" ? folder : null;
	}

	#newIdFor({ id, path }: ReadNote): string {
		if (id !== null && this.#pages.isFree(id)) {
			return id;
		}
		const fromPath = idForPath("p", path);
		const isChance = UNTITLED_NAME.test(stemOf(path));
		return this.#isFirst && !isChance && this.#pages.isFree(fromPath)
			? fromPath
			: newId();
	}

	/** Finds the folders that are no note's, and returns the ones that are gone. */
	#folders(
		{ dirs }: Walked,
		away: readonly PageRecord[],
		jobs: Map<string, Job>
	): PageRecord[] {
		const { index } = this.#pages;
		const gone = new Map(away.map((folder) => [folder.id, folder]));
		for (const { id } of away) {
			index.delete(id);
		}
		for (const folder of index.all()) {
			if (folder.kind === "folder" && index.at(`${folder.path}${NOTE_EXT}`)) {
				gone.set(folder.id, folder);
				index.delete(folder.id);
			}
		}
		const now = Date.now();
		const stat: FileStat = { born: now, mtime: now, size: 0 };
		// Another way to write its name, as in `docs` and `Docs`.
		const names = new Map([...dirs].map((dir) => [nameKey(dir), dir]));
		for (const folder of index.all()) {
			const path = names.get(nameKey(folder.path)) ?? folder.path;
			if (folder.kind === "folder" && path !== folder.path) {
				index.set({ ...folder, path });
				jobs.set(folder.id, { former: folder, stat, text: null });
			}
		}
		const holding = new Set(
			index
				.all()
				.filter((page) => this.#needsFolders(page, jobs.get(page.id)))
				.flatMap((page) => dirsAbove(page.path))
		);
		const fresh = [...holding]
			.sort((left, right) => depthOf(right) - depthOf(left))
			.filter((dir) => !index.nodeAt(dir));
		for (const path of fresh) {
			const former = this.#movedFolder(path, gone);
			if (former) {
				gone.delete(former.id);
			}
			const fromPath = idForPath("f", path);
			const unused = this.#pages.isFree(fromPath) ? fromPath : newId();
			const id = former?.id ?? unused;
			jobs.set(id, { former, stat, text: null });
			index.set({
				dirNode: former?.dirNode ?? null,
				fileId: null,
				hash: "",
				id,
				kind: "folder",
				mtime: 0,
				parent: former?.parent ?? null,
				path,
				size: 0,
				title: former?.title ?? "",
			});
		}
		return [...gone.values()];
	}

	/**
	 * Whether the folders above a page have to be known. When a peer deleted the one it lies in, the
	 * page stays there until the peer says where it goes, as with a note that takes its folder over.
	 */
	#needsFolders({ dirNode, path }: PageRecord, job: Job | undefined): boolean {
		const isMoved = job !== undefined && job.former?.path !== path;
		const isLost =
			dirNode !== null &&
			!(this.#pages.index.get(dirNode) || this.#pages.isGone(dirNode));
		return isMoved || isLost;
	}

	/** The missing folder whose pages now lie in `dir`. */
	#movedFolder(
		dir: string,
		gone: ReadonlyMap<string, PageRecord>
	): PageRecord | null {
		if (gone.size === 0) {
			return null;
		}
		for (const { dirNode, path } of this.#pages.index.all()) {
			const folder = dirname(path) === dir ? gone.get(dirNode ?? "") : null;
			if (folder?.kind === "folder") {
				return folder;
			}
		}
		return null;
	}

	/** Finds the pages that lie in another page's folder than before. */
	#parents({ files }: Walked, jobs: Map<string, Job>): void {
		const { index } = this.#pages;
		for (const page of index.all()) {
			const dir = dirname(page.path);
			const dirNode = index.nodeAt(dir)?.id ?? null;
			const isTop = dir === "" || dir === TRASH_DIR;
			if (dirNode === page.dirNode || (dirNode === null && !isTop)) {
				continue;
			}
			if (!jobs.has(page.id)) {
				const stat = files.get(page.path) ?? { born: 0, mtime: 0, size: 0 };
				jobs.set(page.id, { former: page, stat, text: null });
			}
			index.set({ ...page, dirNode });
		}
	}

	/** Writes the changes into the docs, saves them, and only then tells of them. */
	async #apply(jobs: ReadonlyMap<string, Job>): Promise<void> {
		const all = [...jobs];
		const chunks: [string, Job][][] = [];
		for (let at = 0; at < all.length; at += CHUNK) {
			chunks.push(all.slice(at, at + CHUNK));
		}
		await inOrder(chunks, async (chunk) => {
			const updates: [string, Uint8Array][] = [];
			this.#pages.state.together(() => {
				for (const [id, job] of chunk) {
					const update = this.#applyOne(id, job);
					if (update) {
						updates.push([id, update]);
					}
				}
			});
			for (const [id, update] of updates) {
				this.#pages.docs.tell(id, update);
			}
			for (const [id, { former }] of chunk) {
				if (former) {
					this.#moveLive(id, former);
				} else {
					this.#pages.arrived(id);
				}
			}
			await sleep(0);
		});
	}

	/**
	 * A file that moves just after it was put where a peer wants it: what was last saved knows
	 * nothing of the peer's move, so this one has to go on top of it.
	 */
	#moveLive(id: string, former: PageRecord): void {
		const { docs, index } = this.#pages;
		const record = index.get(id);
		const doc = docs.isDirty(id) ? docs.get(id) : null;
		if (!(record && doc)) {
			return;
		}
		const { dirNode, path, title } = record;
		const trashed = isInTrash(path);
		const isRenamed = stemOf(former.path) !== stemOf(path);
		const isTrashMove = isInTrash(former.path) !== trashed;
		writeMeta(
			doc,
			{
				...(former.dirNode === dirNode ? {} : { parentId: dirNode }),
				...(isRenamed ? { title } : {}),
				...(isTrashMove
					? { trashedAt: trashed ? isoOf(Date.now()) : null }
					: {}),
			},
			ORIGIN_LOCAL
		);
	}

	#applyOne(id: string, { former, stat, text }: Job): Uint8Array | null {
		const { ahead, docs, index } = this.#pages;
		const record = index.get(id);
		if (!record) {
			// Deleted by a peer while this scan ran.
			return null;
		}
		const { dirNode, kind, path } = record;
		const isMoved = former === null || former.dirNode !== dirNode;
		const trashed = isInTrash(path);
		const isTrashMove = former !== null && isInTrash(former.path) !== trashed;
		const place: NotePlace = {
			formerTitle: former?.title ?? null,
			id,
			path,
			stat,
			...(isMoved ? { parentId: dirNode } : {}),
			...(isTrashMove ? { trashedAt: trashed ? isoOf(Date.now()) : null } : {}),
		};
		if (text !== null && (ahead.has(id) || (!former && docs.has(id)))) {
			this.#join(record, text, place);
			return null;
		}
		const { result, state, update } = docs.fromFile(id, (doc: Doc) => {
			const title =
				kind === "folder"
					? folderIntoDoc(doc, place)
					: noteIntoDoc(doc, text, place);
			return { meta: readMeta(doc), title };
		});
		const { meta, title } = result;
		this.#pages.save(
			{
				...record,
				kind: meta?.kind ?? kind,
				parent: meta?.parentId ?? null,
				title,
			},
			state,
			ahead.has(id)
		);
		return update;
	}

	/**
	 * A file and a doc that came about apart from each other, such as a page that arrived from a
	 * peer while its file was copied here. Both texts stay.
	 */
	#join(record: PageRecord, text: string, place: NotePlace): void {
		const { docs } = this.#pages;
		const live = docs.get(record.id);
		const peers = docs.encode(record.id);
		if (!(live && peers)) {
			return;
		}
		const own = createPageDoc(record.id);
		const title = noteIntoDoc(own, text, { ...place, formerTitle: null });
		settleOnHost(live, peers, ownCopyOf(own), ORIGIN_LOCAL);
		own.destroy();
		const state = docs.encode(record.id) ?? peers;
		const parent = readMeta(live)?.parentId ?? null;
		this.#pages.save({ ...record, parent, title }, state, true);
		docs.touch(record.id);
	}

	#drop(records: readonly PageRecord[]): void {
		for (const record of records) {
			if (!this.#pages.isGone(record.id)) {
				this.#pages.remove(record.id, record, false);
			}
		}
	}
}
