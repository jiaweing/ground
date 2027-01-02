import { baseFileText } from "@ground/core/files/base-file";
import {
	fileStemForTitle,
	nameForTitle,
	nameKey,
	titleFromFile,
	uniqueStem,
} from "@ground/core/files/names";
import {
	baseFilePathOf,
	basename,
	childrenDirOf,
	dirname,
	isIgnoredPath,
	isInTrash,
	isNotePath,
	isWithin,
	joinPath,
	notePathIn,
	OWN_BASE,
	rebase,
	stemOf,
	TRASH_DIR,
	trashPathOf,
	untrashPath,
} from "@ground/core/files/paths";
import { ORIGIN_LOCAL } from "@ground/core/model/events";
import type { PageMeta } from "@ground/core/model/page";
import { readSchema, readViews } from "@ground/core/yjs/database";
import { readMeta, writeMeta } from "@ground/core/yjs/layout";
import type { Doc } from "yjs";
import { blake3Hex, utf8 } from "./bytes";
import { type FileRead, type FolderDisk, inOrder } from "./folder-disk";
import { docToNote, noteText } from "./folder-page";
import { type FolderPages, StaleDiskError } from "./folder-pages";
import type { PageRecord } from "./folder-state";

/** A number a file name got because the name itself was taken. */
const NUMBER = /^ \d+$/;
/** How often a page that is in the way is moved before this one takes another name. */
const MAX_TRIES = 3;

/** Where a page's file goes. */
interface Place {
	dir: string;
	/** A better name is taken for now: place the page again when it is free. */
	isTemporary: boolean;
	/** The doc's revision this place is for. */
	revision: number;
	stem: string;
}

export interface FlushResult {
	/** Files that could not be written, with the reason. */
	failed: Map<string, string>;
	/** The disk changed under way: scan it, then write again. */
	stale: boolean;
}

const childDirOf = ({ kind, path }: PageRecord): string =>
	kind === "folder" ? path : childrenDirOf(path);

const pathIn = (dir: string, stem: string, { kind }: PageMeta): string =>
	kind === "folder" ? joinPath(dir, stem) : notePathIn(dir, stem);

/** Whether a file called `stem` can hold a page with this title. */
const fits = (stem: string, title: string, trashed: boolean): boolean => {
	const wanted = fileStemForTitle(title);
	return (
		stem === wanted ||
		titleFromFile(stem, title) === title ||
		(trashed &&
			stem.startsWith(wanted) &&
			NUMBER.test(stem.slice(wanted.length)))
	);
};

const isOwnBase = ({ bytes }: FileRead): boolean =>
	Buffer.from(bytes.subarray(0, OWN_BASE.length)).equals(utf8(OWN_BASE));

const inTrash = (dir: string): string =>
	dir === "" ? TRASH_DIR : trashPathOf(dir);

const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/** Brings what peers changed in the docs into the files. */
export class FolderFlush {
	readonly #disk: FolderDisk;
	readonly #pages: FolderPages;

	constructor(disk: FolderDisk, pages: FolderPages) {
		this.#disk = disk;
		this.#pages = pages;
	}

	/** Writes every page whose doc says more than its file. */
	async run(): Promise<FlushResult> {
		const { docs, index, problems } = this.#pages;
		const failed = new Map<string, string>();
		let stale = false;
		await inOrder(docs.dirty().sort(), async (id) => {
			try {
				await this.#settle(id, new Set());
			} catch (error) {
				const path = index.get(id)?.path ?? id;
				if (!(error instanceof StaleDiskError)) {
					failed.set(path, messageOf(error));
				} else if (!problems.has(path)) {
					stale = true;
				}
				// What peers changed in a file with a mistake in it waits until that is put right.
			}
		});
		return { failed, stale };
	}

	/** Puts away the files of pages a peer deleted. */
	async discard(): Promise<void> {
		const { state } = this.#pages;
		const all = state.discards();
		// What lies inside a folder goes before the folder.
		const deepest = all.sort((left, right) =>
			left.path < right.path ? 1 : -1
		);
		await inOrder(deepest, async ({ hash, path }) => {
			if (hash === "") {
				await this.#disk.removeEmptyDir(path);
			} else {
				await this.#discardNote(path, hash);
			}
			state.removeDiscard(path);
		});
	}

	async #discardNote(path: string, hash: string): Promise<void> {
		const file = await this.#disk.read(path);
		// Somebody wrote to it after the page was deleted: it becomes a page again.
		if (file?.hash !== hash) {
			return;
		}
		if (isInTrash(path)) {
			await this.#disk.removeFile(path);
			await this.#disk.removeEmptyDir(childrenDirOf(path));
			await this.#prune(dirname(path));
			return;
		}
		const dir = inTrash(dirname(path));
		const names = (await this.#disk.list(dir)).filter(isNotePath);
		const taken = new Set(names.map((name) => nameKey(stemOf(name))));
		const stem = uniqueStem(stemOf(path), taken);
		const target = notePathIn(dir, stem);
		this.#pages.keep(target);
		await this.#disk.moveFile(path, target);
		await this.#disk.removeEmptyDir(childrenDirOf(path));
	}

	/** Brings one page's file in line with its doc, after every page it depends on. */
	async #settle(id: string, trail: Set<string>): Promise<void> {
		const { docs, index } = this.#pages;
		const doc = docs.get(id);
		if (!(doc && docs.isDirty(id) && readMeta(doc))) {
			return;
		}
		trail.add(id);
		this.#breakLoop(id);
		const parentId = readMeta(doc)?.parentId ?? null;
		if (parentId !== null && !trail.has(parentId)) {
			await this.#settle(parentId, trail);
		}
		const place = await this.#placeFor(id, doc, trail, 0);
		const meta = readMeta(doc);
		if (!(place && meta) || this.#pages.isGone(id)) {
			return;
		}
		const target = pathIn(place.dir, place.stem, meta);
		const record = this.#asKind(index.get(id), meta);
		if (record && record.path !== target) {
			await this.#move(record, target);
		}
		const isWritten =
			meta.kind === "folder"
				? await this.#writeFolder(id, target)
				: await this.#writeNote(id, doc, target);
		if (isWritten && !place.isTemporary) {
			docs.written(id, place.revision);
		}
		if (!record) {
			this.#pages.arrived(id);
		}
		trail.delete(id);
	}

	/** A page that a peer turned into a plain folder keeps its subpages and loses its note. */
	#asKind(record: PageRecord | null, meta: PageMeta): PageRecord | null {
		if (!record || meta.kind !== "folder" || record.kind === "folder") {
			return record;
		}
		const { hash, path } = record;
		const folder: PageRecord = {
			...record,
			hash: "",
			kind: "folder",
			path: childrenDirOf(path),
		};
		this.#pages.state.addDiscard({ hash, path });
		this.#pages.relocate([folder]);
		return folder;
	}

	/** Two devices can each move a page into the other: the one with the lowest id goes to the top. */
	#breakLoop(id: string): void {
		const path: string[] = [];
		let at: string | null = id;
		while (at !== null && !path.includes(at)) {
			path.push(at);
			at = this.#parentOf(at);
		}
		if (at === null) {
			return;
		}
		const lowest = path.slice(path.indexOf(at)).sort()[0] ?? id;
		const doc = this.#pages.docs.get(lowest);
		if (doc) {
			writeMeta(doc, { parentId: null }, ORIGIN_LOCAL);
		}
	}

	#parentOf(id: string): string | null {
		const { docs, index } = this.#pages;
		if (docs.isDirty(id)) {
			const doc = docs.get(id);
			return doc ? (readMeta(doc)?.parentId ?? null) : null;
		}
		return index.get(id)?.parent ?? null;
	}

	/** The folder a page belongs in. */
	#dirFor(meta: PageMeta, record: PageRecord | null): string {
		const parent = meta.parentId ? this.#pages.index.get(meta.parentId) : null;
		const trashed =
			meta.trashedAt !== null || (parent !== null && isInTrash(parent.path));
		let dir = parent ? untrashPath(childDirOf(parent)) : "";
		if (meta.parentId !== null && !parent && record) {
			// Its parent is not here, or not yet: it stays where it is.
			const isSame = isInTrash(record.path) === trashed;
			dir = isSame ? untrashPath(dirname(record.path)) : "";
		}
		return trashed ? inTrash(dir) : dir;
	}

	/** Finds a page its folder and a name there. Null when the page is gone. */
	async #placeFor(
		id: string,
		doc: Doc,
		trail: Set<string>,
		tries: number
	): Promise<Place | null> {
		const { docs, index } = this.#pages;
		const meta = readMeta(doc);
		if (!meta) {
			return null;
		}
		const revision = docs.revision(id);
		const record = index.get(id);
		const dir = this.#dirFor(meta, record);
		const trashed = isInTrash(dir);
		const isHere = record !== null && dirname(record.path) === dir;
		if (isHere && fits(stemOf(record.path), meta.title, trashed)) {
			return { dir, isTemporary: false, revision, stem: stemOf(record.path) };
		}
		const taken = await this.#namesIn(dir, record);
		const wanted = fileStemForTitle(meta.title);
		if (!taken.has(nameKey(wanted))) {
			return { dir, isTemporary: false, revision, stem: wanted };
		}
		const free = uniqueStem(wanted, taken);
		if (trashed) {
			return { dir, isTemporary: false, revision, stem: free };
		}
		const rival =
			index.at(notePathIn(dir, wanted)) ?? index.at(joinPath(dir, wanted));
		if (!rival || trail.has(rival.id) || tries >= MAX_TRIES) {
			return { dir, isTemporary: true, revision, stem: free };
		}
		if (!docs.isDirty(rival.id)) {
			// The same page keeps the name on every device, and the other one gets a number.
			if (rival.id < id) {
				const isSame = docs.revision(id) === revision;
				const named = nameForTitle(meta.title, taken);
				writeMeta(doc, { title: named.title }, ORIGIN_LOCAL);
				return {
					dir,
					isTemporary: false,
					revision: isSame ? docs.revision(id) : revision,
					stem: named.stem,
				};
			}
			const other = docs.get(rival.id);
			const title = (other && readMeta(other)?.title) ?? wanted;
			if (other) {
				const named = nameForTitle(title, taken);
				writeMeta(other, { title: named.title }, ORIGIN_LOCAL);
			}
		}
		await this.#settle(rival.id, trail);
		return this.#placeFor(id, doc, trail, tries + 1);
	}

	/** The names in use in a folder, without the page's own. */
	async #namesIn(dir: string, own: PageRecord | null): Promise<Set<string>> {
		const { index, problems } = this.#pages;
		const names = new Set<string>();
		const paths = (await this.#disk.list(dir))
			.map((name) => joinPath(dir, name))
			.filter((path) => !isIgnoredPath(path, isInTrash(path)));
		await inOrder(paths, async (path) => {
			const page = index.at(path);
			if ((own && page?.id === own.id) || !(page || isNotePath(path))) {
				return;
			}
			const isKnown =
				page !== null || problems.has(path) || this.#pages.isKept(path);
			// A note that was not there at the last look; a folder or link with such a name can stay.
			if (!isKnown && (await this.#disk.stat(path))) {
				throw new StaleDiskError(path);
			}
			names.add(nameKey(stemOf(path)));
		});
		return names;
	}

	/** Moves a page's file with the folder of its subpages. */
	async #move(record: PageRecord, target: string): Promise<void> {
		const { docs, index, state } = this.#pages;
		const from = childDirOf(record);
		const to = record.kind === "folder" ? target : childrenDirOf(target);
		if (record.kind !== "folder") {
			const names = await this.#disk.list(dirname(target));
			if (names.includes(basename(target))) {
				throw new StaleDiskError(target);
			}
			if (!(await this.#disk.stat(record.path))) {
				throw new StaleDiskError(record.path);
			}
			await this.#disk.moveFile(record.path, target);
			await this.#moveBase(record.path, target);
		}
		if (from !== to) {
			await this.#disk.moveDir(from, to);
		}
		const inside = index
			.all()
			.filter(({ id, path }) => id !== record.id && isWithin(path, from));
		const moved = inside.map((page) => ({
			...page,
			path: rebase(page.path, from, to),
		}));
		state.together(() => {
			for (const { hash, path } of state.discards()) {
				if (path === record.path || isWithin(path, from)) {
					const next = path === record.path ? target : rebase(path, from, to);
					state.removeDiscard(path);
					state.addDiscard({ hash, path: next });
				}
			}
		});
		const isHere = index.get(record.id) !== null;
		const dirNode = index.nodeAt(dirname(target))?.id ?? null;
		this.#pages.relocate([
			...moved,
			...(isHere ? [{ ...record, dirNode, path: target }] : []),
		]);
		if (isInTrash(from) && !isInTrash(to)) {
			// A subpage that was in the trash on its own goes back into it.
			for (const { id } of moved) {
				const doc = docs.get(id);
				if (doc && readMeta(doc)?.trashedAt) {
					docs.touch(id);
				}
			}
		}
		await this.#prune(dirname(record.path));
	}

	/** Takes the `.base` file Ground wrote for a database along. */
	async #moveBase(from: string, to: string): Promise<void> {
		const source = baseFilePathOf(from);
		const base = await this.#disk.read(source);
		const target = baseFilePathOf(to);
		if (!(base && isOwnBase(base)) || (await this.#disk.stat(target))) {
			return;
		}
		await this.#disk.moveFile(source, target);
	}

	/** Removes the folders a moved page leaves empty, unless they are pages of their own. */
	async #prune(dir: string): Promise<void> {
		const isOwn = this.#pages.index.at(dir) !== null;
		if (dir === "" || isOwn || (await this.#disk.list(dir)).length > 0) {
			return;
		}
		await this.#disk.removeEmptyDir(dir);
		await this.#prune(dirname(dir));
	}

	async #writeFolder(id: string, path: string): Promise<boolean> {
		await this.#disk.makeDir(path);
		const { docs, index } = this.#pages;
		const doc = docs.get(id);
		const state = docs.encode(id);
		if (this.#pages.isGone(id) || !(doc && state)) {
			await this.#disk.removeEmptyDir(path);
			return false;
		}
		this.#pages.save(
			{
				dirNode: index.nodeAt(dirname(path))?.id ?? null,
				fileId: null,
				hash: "",
				id,
				kind: "folder",
				mtime: 0,
				parent: readMeta(doc)?.parentId ?? null,
				path,
				size: 0,
				title: stemOf(path),
			},
			state
		);
		return true;
	}

	/** The note as it is now, when it is as it was last seen. */
	async #current(id: string, path: string): Promise<FileRead | null> {
		const record = this.#pages.index.get(id);
		const file = await this.#disk.read(path);
		const hash = record && record.kind !== "folder" ? record.hash : undefined;
		if (file?.hash !== hash) {
			throw new StaleDiskError(path);
		}
		return file;
	}

	async #writeNote(id: string, doc: Doc, path: string): Promise<boolean> {
		const { docs, index, state } = this.#pages;
		const file = await this.#current(id, path);
		const note = file ? noteText(file.bytes) : null;
		const meta = readMeta(doc);
		const saved = docs.encode(id);
		if (!(meta && saved) || this.#pages.isGone(id)) {
			return false;
		}
		const text = note && "text" in note ? note.text : null;
		const next = docToNote(doc, meta, stemOf(path), text);
		const record: PageRecord = {
			dirNode: index.nodeAt(dirname(path))?.id ?? null,
			fileId: next.fileId,
			hash: blake3Hex(next.bytes),
			id,
			kind: meta.kind,
			mtime: file?.stat.mtime ?? 0,
			parent: meta.parentId,
			path,
			size: next.bytes.length,
			title: next.title,
		};
		if (!next.same) {
			state.stage(record, saved, record.hash);
			const now = await this.#disk.stat(path);
			if (now?.mtime !== file?.stat.mtime || now?.size !== file?.stat.size) {
				state.settle(id, false);
				throw new StaleDiskError(path);
			}
			const time = file ? null : new Date(meta.updated);
			const stat = await this.#disk.write(path, next.bytes, time);
			record.mtime = stat.mtime;
			record.size = stat.size;
		}
		if (this.#pages.isGone(id)) {
			// Deleted by a peer while it was written.
			state.addDiscard({ hash: record.hash, path });
			return false;
		}
		this.#pages.save(record, saved);
		if (meta.kind === "database") {
			await this.#writeBase(doc, path, file === null);
		}
		return true;
	}

	/** Keeps the `.base` file beside a database as the app does; one the person made stays theirs. */
	async #writeBase(doc: Doc, path: string, isNew: boolean): Promise<void> {
		const target = baseFilePathOf(path);
		const base = await this.#disk.read(target);
		if (base ? !isOwnBase(base) : !isNew) {
			return;
		}
		const text = baseFileText(path, readSchema(doc), readViews(doc));
		const bytes = utf8(text);
		if (!base || blake3Hex(bytes) !== base.hash) {
			await this.#disk.write(target, bytes);
		}
	}
}
