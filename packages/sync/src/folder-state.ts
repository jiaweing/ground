import { Database } from "bun:sqlite";
import type { PageKind } from "@ground/core/model/page";

/** What sync knows of one page or folder on disk, as of the last time both agreed. */
export interface PageRecord {
	/** The page or folder whose folder it lies in; null at the top level. */
	dirNode: string | null;
	/** The `id:` in the file, which a person can change; the page is always `id`. */
	fileId: string | null;
	/** BLAKE3 of the file's bytes; empty for a folder. */
	hash: string;
	id: string;
	kind: PageKind;
	mtime: number;
	/** The parent the page's doc named, which may not have arrived yet. */
	parent: string | null;
	path: string;
	size: number;
	/** The title as the file says it. */
	title: string;
}

export interface AssetRow {
	hash: string;
	mtime: number;
	path: string;
	size: number;
}

/** A deleted page's file, to be put away if nobody changed it. */
export interface Discard {
	hash: string;
	path: string;
}

/** A write that was announced: the file may or may not have been written. */
export interface StagedWrite {
	hash: string;
	id: string;
	path: string;
}

const VERSION = 1;

const TABLES = `
CREATE TABLE IF NOT EXISTS pages (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	path TEXT NOT NULL,
	fileId TEXT,
	title TEXT NOT NULL,
	parent TEXT,
	dirNode TEXT,
	hash TEXT NOT NULL,
	mtime REAL NOT NULL,
	size INTEGER NOT NULL,
	state BLOB NOT NULL,
	ahead INTEGER NOT NULL DEFAULT 0,
	nextState BLOB,
	nextHash TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS gone (id TEXT PRIMARY KEY) STRICT;
CREATE TABLE IF NOT EXISTS kept (path TEXT PRIMARY KEY) STRICT;
CREATE TABLE IF NOT EXISTS discards (path TEXT PRIMARY KEY, hash TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS assets (
	path TEXT PRIMARY KEY,
	hash TEXT NOT NULL,
	mtime REAL NOT NULL,
	size INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS dropped (hash TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
`;

const RECORD_COLUMNS =
	"id, kind, path, fileId, title, parent, dirNode, hash, mtime, size";

const isBusy = (error: unknown): boolean =>
	String((error as { code?: unknown } | null)?.code).startsWith("SQLITE_BUSY");

/** The folder is being synced by another window or program. */
export class FolderBusyError extends Error {
	constructor() {
		super("Another program is already syncing this folder");
		this.name = "FolderBusyError";
	}
}

/**
 * What the folder adapter remembers between runs, in `.ground/sync/state.db`: for every page, where
 * its file is, what was in it when it last agreed with its Yjs doc, and that doc. Every change is on
 * disk when a method returns, so nothing is told to a peer that a crash could take back.
 */
export class FolderState {
	readonly #db: Database;

	private constructor(db: Database) {
		this.#db = db;
	}

	/** Opens the file and locks it, so two programs never sync one folder at a time. */
	static open(file: string): FolderState {
		const db = new Database(file, { create: true, strict: true });
		try {
			db.run("PRAGMA busy_timeout = 0");
			db.run("PRAGMA locking_mode = EXCLUSIVE");
			db.run("PRAGMA journal_mode = WAL");
			db.run("PRAGMA synchronous = FULL");
			db.run("BEGIN IMMEDIATE");
			db.run(TABLES);
			db.run(`PRAGMA user_version = ${VERSION}`);
			db.run("COMMIT");
		} catch (error) {
			db.close();
			throw isBusy(error) ? new FolderBusyError() : error;
		}
		return new FolderState(db);
	}

	/** Makes every change inside `work` at once, or none of them. */
	together(work: () => void): void {
		this.#db.transaction(work)();
	}

	records(): PageRecord[] {
		return this.#db
			.query<PageRecord, []>(`SELECT ${RECORD_COLUMNS} FROM pages`)
			.all();
	}

	/** The page's Yjs state, which says what its file said. */
	stateOf(id: string): Uint8Array | null {
		const row = this.#db
			.query<{ state: Uint8Array }, [string]>(
				"SELECT state FROM pages WHERE id = ?"
			)
			.get(id);
		return row?.state ?? null;
	}

	/** Pages whose doc says more than their file, which was not written yet. */
	ahead(): string[] {
		return this.#db
			.query<{ id: string }, []>("SELECT id FROM pages WHERE ahead = 1")
			.all()
			.map(({ id }) => id);
	}

	/** Saves a page and ends the write announced for it, if there was one. */
	save(record: PageRecord, state: Uint8Array, ahead = false): void {
		this.#db
			.query(
				`INSERT OR REPLACE INTO pages (${RECORD_COLUMNS}, state, ahead)
				VALUES ($id, $kind, $path, $fileId, $title, $parent, $dirNode, $hash, $mtime, $size, $state, $ahead)`
			)
			.run({ ...record, ahead: ahead ? 1 : 0, state });
	}

	/** Saves where a page is and what its file looks like; its doc is as it was. */
	update(record: PageRecord): void {
		this.#db
			.query(
				`UPDATE pages SET kind = $kind, path = $path, fileId = $fileId, title = $title,
				parent = $parent, dirNode = $dirNode, hash = $hash, mtime = $mtime, size = $size
				WHERE id = $id`
			)
			.run({ ...record });
	}

	/** Announces a write of a page's file, so a crash in the middle of it can be sorted out. */
	stage(record: PageRecord, state: Uint8Array, hash: string): void {
		this.#db
			.query(
				`INSERT INTO pages (${RECORD_COLUMNS}, state, nextState, nextHash)
				VALUES ($id, $kind, $path, $fileId, $title, $parent, $dirNode, '', 0, 0, x'', $state, $hash)
				ON CONFLICT (id) DO UPDATE SET nextState = $state, nextHash = $hash,
				kind = excluded.kind, path = excluded.path`
			)
			.run({
				dirNode: record.dirNode,
				fileId: record.fileId,
				hash,
				id: record.id,
				kind: record.kind,
				parent: record.parent,
				path: record.path,
				state,
				title: record.title,
			});
	}

	staged(): StagedWrite[] {
		return this.#db
			.query<StagedWrite, []>(
				"SELECT id, path, nextHash AS hash FROM pages WHERE nextHash IS NOT NULL"
			)
			.all();
	}

	/** Ends an announced write: the file has the new text, or still the old one. */
	settle(id: string, written: boolean): void {
		if (written) {
			this.#db
				.query(
					"UPDATE pages SET state = nextState, hash = nextHash, mtime = 0, ahead = 0 WHERE id = ?"
				)
				.run(id);
		}
		this.#db
			.query(
				"UPDATE pages SET nextState = NULL, nextHash = NULL WHERE id = ?"
			)
			.run(id);
		// Its file never came to be: whoever sent the page sends it again.
		this.#db
			.query(
				"DELETE FROM pages WHERE id = ? AND hash = '' AND kind <> 'folder'"
			)
			.run(id);
	}

	gone(): string[] {
		return this.#db
			.query<{ id: string }, []>("SELECT id FROM gone")
			.all()
			.map(({ id }) => id);
	}

	/** Forgets a page and remembers that it was deleted. */
	remove(id: string): void {
		this.together(() => {
			this.#db.query("DELETE FROM pages WHERE id = ?").run(id);
			this.#db.query("INSERT OR IGNORE INTO gone VALUES (?)").run(id);
		});
	}

	discards(): Discard[] {
		return this.#db
			.query<Discard, []>("SELECT path, hash FROM discards")
			.all();
	}

	addDiscard({ hash, path }: Discard): void {
		this.#db
			.query("INSERT OR REPLACE INTO discards (path, hash) VALUES (?, ?)")
			.run(path, hash);
	}

	removeDiscard(path: string): void {
		this.#db.query("DELETE FROM discards WHERE path = ?").run(path);
	}

	/** Files in the trash that are no page any more, kept for the person. */
	kept(): string[] {
		return this.#db
			.query<{ path: string }, []>("SELECT path FROM kept")
			.all()
			.map(({ path }) => path);
	}

	keep(path: string): void {
		this.#db.query("INSERT OR IGNORE INTO kept VALUES (?)").run(path);
	}

	unkeep(path: string): void {
		this.#db.query("DELETE FROM kept WHERE path = ?").run(path);
	}

	assets(): AssetRow[] {
		return this.#db
			.query<AssetRow, []>("SELECT path, hash, mtime, size FROM assets")
			.all();
	}

	saveAsset(asset: AssetRow): void {
		this.#db
			.query(
				"INSERT OR REPLACE INTO assets (path, hash, mtime, size) VALUES ($path, $hash, $mtime, $size)"
			)
			.run({ ...asset });
		this.#db.query("DELETE FROM dropped WHERE hash = ?").run(asset.hash);
	}

	removeAsset(path: string): void {
		this.#db.query("DELETE FROM assets WHERE path = ?").run(path);
	}

	/** Assets deleted here, by hash, with the name each had. */
	dropped(): Map<string, string> {
		return new Map(
			this.#db
				.query<{ hash: string; name: string }, []>(
					"SELECT hash, name FROM dropped"
				)
				.all()
				.map(({ hash, name }) => [hash, name])
		);
	}

	drop(hash: string, name: string): void {
		this.#db
			.query("INSERT OR REPLACE INTO dropped (hash, name) VALUES (?, ?)")
			.run(hash, name);
	}

	close(): void {
		this.#db.close();
	}
}
