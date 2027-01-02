import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import {
	lstat,
	mkdir,
	open,
	readdir,
	readFile,
	rename,
	rmdir,
	unlink,
	utimes,
} from "node:fs/promises";
import { join } from "node:path";
import {
	dirname,
	isIgnoredPath,
	isInTrash,
	joinPath,
} from "@ground/core/files/paths";
import { sleep } from "bun";
import { blake3Hex } from "./bytes";

/** A file's time and size: the same pair means nobody wrote to it. */
export interface FileStat {
	born: number;
	mtime: number;
	size: number;
}

/** Everything in the workspace folder, by workspace path. */
export interface Walked {
	dirs: Set<string>;
	files: Map<string, FileStat>;
	/** Folders that could not be read: what they hold is unknown, not deleted. */
	unreadable: string[];
}

/** Runs the work for each item, one after the other. */
export const inOrder = async <T>(
	items: Iterable<T>,
	work: (item: T) => Promise<void>
): Promise<void> => {
	for (const item of items) {
		// biome-ignore lint/performance/noAwaitInLoops: each one waits for the one before it
		await work(item);
	}
};

const codeOf = (error: unknown): string =>
	String((error as NodeJS.ErrnoException | null)?.code);

const MISSING = new Set(["ENOENT", "ENOTDIR"]);

/** The result, or null when the file or folder is not there. */
const orMissing = async <T>(work: Promise<T>): Promise<T | null> => {
	try {
		return await work;
	} catch (error) {
		if (MISSING.has(codeOf(error))) {
			return null;
		}
		throw error;
	}
};

/** How long to wait before a file another program holds is tried again. */
const RENAME_WAITS_MS = [50, 100, 200, 400, 800];
const HELD = new Set(["EACCES", "EBUSY", "EPERM"]);

const renameHeld = async (from: string, to: string, tries = 0) => {
	try {
		await rename(from, to);
	} catch (error) {
		const wait = RENAME_WAITS_MS[tries];
		if (wait === undefined || !HELD.has(codeOf(error))) {
			throw error;
		}
		await sleep(wait);
		await renameHeld(from, to, tries + 1);
	}
};

const statOf = (stats: Stats): FileStat => ({
	born: stats.birthtimeMs,
	mtime: stats.mtimeMs,
	size: stats.size,
});

const sameStat = (left: FileStat | null, right: FileStat | null): boolean =>
	left?.mtime === right?.mtime && left?.size === right?.size;

export interface FileRead {
	bytes: Uint8Array;
	hash: string;
	stat: FileStat;
}

/** Reads and writes in one workspace folder, by workspace path. Links are never followed. */
export class FolderDisk {
	readonly root: string;
	/** Where a file is written before it is moved to its place, on the same drive. */
	readonly #temp: string;
	#changes: number;

	constructor(root: string, syncDir: string) {
		this.root = root;
		this.#changes = 0;
		this.#temp = join(syncDir, "writing");
	}

	/** How many files and folders were written, moved or removed here so far. */
	get changes(): number {
		return this.#changes;
	}

	absolute(path: string): string {
		return join(this.root, path);
	}

	/** All files and folders, without the ones Ground leaves alone. Null when the workspace is not there. */
	async walk(): Promise<Walked | null> {
		const out: Walked = { dirs: new Set(), files: new Map(), unreadable: [] };
		if (!(await this.isDir(""))) {
			return null;
		}
		await this.#walkDir("", out);
		return out.unreadable.includes("") ? null : out;
	}

	async #walkDir(dir: string, out: Walked): Promise<void> {
		const entries = await readdir(this.absolute(dir), {
			withFileTypes: true,
		}).catch(() => null);
		if (!entries) {
			out.unreadable.push(dir);
			return;
		}
		const inside: string[] = [];
		const files: string[] = [];
		for (const entry of entries) {
			const path = joinPath(dir, entry.name);
			if (isIgnoredPath(path, isInTrash(path))) {
				continue;
			}
			if (entry.isDirectory()) {
				out.dirs.add(path);
				inside.push(path);
			} else if (entry.isFile()) {
				files.push(path);
			}
		}
		const stats = await Promise.all(files.map((path) => this.stat(path)));
		for (const [index, path] of files.entries()) {
			const stat = stats[index];
			if (stat) {
				out.files.set(path, stat);
			}
		}
		await inOrder(inside, (path) => this.#walkDir(path, out));
	}

	async stat(path: string): Promise<FileStat | null> {
		const stats = await orMissing(lstat(this.absolute(path)));
		return stats?.isFile() ? statOf(stats) : null;
	}

	async isDir(path: string): Promise<boolean> {
		const stats = await orMissing(lstat(this.absolute(path)));
		return stats?.isDirectory() === true;
	}

	/** The names in a folder; none when it is not there. */
	async list(dir: string): Promise<string[]> {
		return (await orMissing(readdir(this.absolute(dir)))) ?? [];
	}

	/** A file's bytes, or null when it is missing or somebody is writing to it. */
	async read(path: string): Promise<FileRead | null> {
		const before = await this.stat(path);
		const bytes = before
			? await orMissing(readFile(this.absolute(path)))
			: null;
		const stat = bytes ? await this.stat(path) : null;
		if (!(bytes && stat && sameStat(before, stat))) {
			return null;
		}
		return { bytes, hash: blake3Hex(bytes), stat };
	}

	/**
	 * Writes a whole file at once: a crash leaves the old one or the new one. With `seen`, what the
	 * file was when it was read (null for no file), nothing is written and null comes back when
	 * somebody changed it since.
	 */
	async write(
		path: string,
		bytes: Uint8Array,
		{ seen, time = null }: { seen?: FileStat | null; time?: Date | null } = {}
	): Promise<FileStat | null> {
		const target = this.absolute(path);
		const old = await orMissing(lstat(target));
		await mkdir(this.#temp, { mode: 0o700, recursive: true });
		await mkdir(this.absolute(dirname(path)), { recursive: true });
		const temp = join(this.#temp, randomUUID());
		const file = await open(temp, "wx", old ? old.mode : 0o666);
		try {
			await file.writeFile(bytes);
			await file.sync();
		} finally {
			await file.close();
		}
		try {
			if (time) {
				await utimes(temp, time, time);
			}
			// Read before the move, which keeps it: right after, somebody may have changed the file
			// already, and their change would count as the one written here.
			const written = statOf(await lstat(temp));
			if (seen !== undefined && !sameStat(seen, await this.stat(path))) {
				await unlink(temp);
				return null;
			}
			await renameHeld(temp, target);
			this.#changes += 1;
			return written;
		} catch (error) {
			await unlink(temp).catch(() => undefined);
			throw error;
		}
	}

	async makeDir(path: string): Promise<void> {
		await mkdir(this.absolute(path), { recursive: true });
		this.#changes += 1;
	}

	/** Moves one file. The caller has made sure that nothing is at `to`. */
	async moveFile(from: string, to: string): Promise<void> {
		await this.makeDir(dirname(to));
		await renameHeld(this.absolute(from), this.absolute(to));
		this.#changes += 1;
	}

	/** Brings a file from outside the notes, such as a received picture, to its place. */
	async bringIn(source: string, to: string): Promise<FileStat> {
		await this.makeDir(dirname(to));
		const stat = statOf(await lstat(source));
		await renameHeld(source, this.absolute(to));
		this.#changes += 1;
		return stat;
	}

	/**
	 * Moves a folder with all it holds. When there is a folder at `to` already the two become one,
	 * and a file whose name is taken there stays where it was.
	 */
	async moveDir(from: string, to: string): Promise<void> {
		if (!(await this.isDir(from))) {
			return;
		}
		const sameName = from.toLowerCase() === to.toLowerCase();
		if (sameName || !(await this.#exists(to))) {
			await this.moveFile(from, to);
			return;
		}
		await inOrder(await this.list(from), async (name) => {
			const source = joinPath(from, name);
			const target = joinPath(to, name);
			if (await this.isDir(source)) {
				await this.moveDir(source, target);
			} else if (!(await this.#exists(target))) {
				await this.moveFile(source, target);
			}
		});
		await this.removeEmptyDir(from);
	}

	async #exists(path: string): Promise<boolean> {
		return (await orMissing(lstat(this.absolute(path)))) !== null;
	}

	async removeFile(path: string): Promise<void> {
		await orMissing(unlink(this.absolute(path)));
		this.#changes += 1;
	}

	/** Removes a folder only when nothing is in it. */
	async removeEmptyDir(path: string): Promise<void> {
		await rmdir(this.absolute(path)).catch(() => undefined);
	}
}
