import { fileTypeOf } from "@ground/core/files/kinds";
import { joinPath } from "@ground/core/files/paths";
import type { NoteFile } from "@ground/core/files/tree";

/**
 * A folder on disk in the desktop app. The Tauri shell (src-tauri/src/folder.rs)
 * reads and writes inside the folders the user picked; these handles give the
 * rest of the app the same shape as the browser's File System Access handles.
 * Each one keeps the id of its folder, so a save that ends after another
 * folder was opened still goes to its own.
 */

interface TauriWindow extends Window {
	__TAURI_INTERNALS__?: {
		convertFileSrc: (path: string, protocol: string) => string;
		invoke: <T>(
			command: string,
			args?: Record<string, unknown> | Uint8Array,
			options?: { headers: Record<string, string> }
		) => Promise<T>;
	};
}

/** Whether this page runs inside the desktop app. */
export const isDesktop = (): boolean =>
	typeof window !== "undefined" &&
	(window as TauriWindow).__TAURI_INTERNALS__ !== undefined;

const MOBILE = /Android|iPhone|iPad/i;
/** Linux on a computer, not Android. */
const LINUX = /Linux(?!; Android)/;

/** Whether this is the phone app: pages live in the app's own folder and there is no folder picker. */
export const isMobileApp = (): boolean =>
	isDesktop() && MOBILE.test(navigator.userAgent);

/** The desktop app on a computer, which runs the chat model with llama.cpp. The phone app uses the web models. */
export const isComputerApp = (): boolean => isDesktop() && !isMobileApp();

/** Calls a command of the desktop app's Tauri shell. */
export const invoke = <T>(
	command: string,
	args?: Record<string, unknown> | Uint8Array,
	options?: { headers: Record<string, string> }
): Promise<T> => {
	const internals = (window as TauriWindow).__TAURI_INTERNALS__;
	if (!internals) {
		return Promise.reject(new Error("Not in the desktop app"));
	}
	return internals.invoke<T>(command, args, options);
};

const notFound = (name: string) =>
	new DOMException(`${name} was not found`, "NotFoundError");

const mismatch = (name: string) =>
	new DOMException(`${name} is not the expected kind`, "TypeMismatchError");

/** What went wrong in the shell, under the name the browser gives it. */
const diskError = (error: unknown): Error => {
	const message = String(error);
	if (message.startsWith("NotFound:")) {
		return new DOMException(message, "NotFoundError");
	}
	return message.startsWith("Denied:")
		? new DOMException(message, "NotAllowedError")
		: new Error(message);
};

const stat = (folder: string, path: string) =>
	invoke<"dir" | "file" | null>("folder_stat", { folder, path });

const write = (folder: string, path: string, bytes: Uint8Array) =>
	invoke("folder_write", bytes, {
		headers: {
			"x-folder": encodeURIComponent(folder),
			"x-path": encodeURIComponent(path),
		},
	});

/** How to follow a scan of a folder, and end it early. */
export interface ScanOptions {
	/** Hears how many notes were found so far. */
	onCount?: (count: number) => void;
	signal?: AbortSignal;
}

/** Scans are told apart by a number; a random start keeps them apart after a reload. */
let lastScan = Math.floor(Math.random() * 2 ** 31);

class DiskFile {
	readonly kind = "file";
	readonly name: string;
	readonly #folder: string;
	readonly #path: string;

	constructor(folder: string, path: string, name: string) {
		this.#folder = folder;
		this.#path = path;
		this.name = name;
	}

	/** The shell's command for this file. */
	run<T>(command: "file_media" | "file_open" | "file_reveal"): Promise<T> {
		return invoke<T>(command, { folder: this.#folder, path: this.#path });
	}

	async getFile(): Promise<File> {
		const bytes = await invoke<ArrayBuffer>("folder_read", {
			folder: this.#folder,
			path: this.#path,
		});
		return new File([bytes], this.name, { type: fileTypeOf(this.name) });
	}

	createWritable() {
		const parts: BlobPart[] = [];
		const folder = this.#folder;
		const path = this.#path;
		return Promise.resolve({
			close: async () => {
				const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
				await write(folder, path, bytes);
			},
			write: (data: BlobPart) => {
				parts.push(data);
				return Promise.resolve();
			},
		});
	}
}

class DiskDir {
	readonly kind = "directory";
	readonly name: string;
	readonly #folder: string;
	readonly #path: string;

	constructor(folder: string, path: string, name: string) {
		this.#folder = folder;
		this.#path = path;
		this.name = name;
	}

	async getDirectoryHandle(
		name: string,
		options?: { create?: boolean }
	): Promise<DiskDir> {
		const folder = this.#folder;
		const path = joinPath(this.#path, name);
		const kind = await stat(folder, path);
		if (kind === "file") {
			throw mismatch(name);
		}
		if (!kind) {
			if (!options?.create) {
				throw notFound(name);
			}
			await invoke("folder_mkdir", { folder, path });
		}
		return new DiskDir(folder, path, name);
	}

	async getFileHandle(
		name: string,
		options?: { create?: boolean }
	): Promise<DiskFile> {
		const folder = this.#folder;
		const path = joinPath(this.#path, name);
		const kind = await stat(folder, path);
		if (kind === "dir") {
			throw mismatch(name);
		}
		if (!kind) {
			if (!options?.create) {
				throw notFound(name);
			}
			await write(folder, path, new Uint8Array());
		}
		return new DiskFile(folder, path, name);
	}

	async *entries(): AsyncGenerator<[string, DiskDir | DiskFile]> {
		const folder = this.#folder;
		const list = await invoke<{ dir: boolean; name: string }[]>("folder_list", {
			folder,
			path: this.#path,
		});
		for (const { dir, name } of list) {
			const path = joinPath(this.#path, name);
			yield [
				name,
				dir
					? new DiskDir(folder, path, name)
					: new DiskFile(folder, path, name),
			];
		}
	}

	async removeEntry(
		name: string,
		options?: { recursive?: boolean }
	): Promise<void> {
		await invoke("folder_remove", {
			folder: this.#folder,
			path: joinPath(this.#path, name),
			recursive: options?.recursive ?? false,
		});
	}

	/** Every note and file in the folder, read by the shell in one go. */
	async scan({ onCount, signal }: ScanOptions): Promise<NoteFile[]> {
		signal?.throwIfAborted();
		lastScan += 1;
		const scan = lastScan;
		const stop = () => {
			invoke("folder_scan_stop", { scan }).catch(() => undefined);
		};
		const count = () => {
			invoke<number>("folder_scanned", { scan }).then(
				(found) => found > 0 && onCount?.(found),
				() => undefined
			);
		};
		signal?.addEventListener("abort", stop, { once: true });
		const timer = onCount ? setInterval(count, 100) : undefined;
		try {
			return await invoke<NoteFile[]>("folder_scan", {
				folder: this.#folder,
				path: this.#path,
				scan,
			});
		} catch (error) {
			signal?.throwIfAborted();
			throw diskError(error);
		} finally {
			clearInterval(timer);
			signal?.removeEventListener("abort", stop);
		}
	}
}

/** The notes and files in a folder on disk, or null for a folder the browser reads. */
export const scanDisk = (
	dir: FileSystemDirectoryHandle,
	options: ScanOptions
): Promise<NoteFile[]> | null => {
	const disk: unknown = dir;
	return disk instanceof DiskDir ? disk.scan(options) : null;
};

const diskFile = (handle: FileSystemFileHandle): DiskFile | null => {
	const disk: unknown = handle;
	return disk instanceof DiskFile ? disk : null;
};

/** Opens a file in its own app. Only in the desktop app on a computer. */
export const openInApp = (handle: FileSystemFileHandle): Promise<void> =>
	diskFile(handle)?.run("file_open") ?? Promise.reject(notFound(handle.name));

/** Shows a file in Explorer, Finder or the file manager. Only in the desktop app on a computer. */
export const showInFolder = (handle: FileSystemFileHandle): Promise<void> =>
	diskFile(handle)?.run("file_reveal") ?? Promise.reject(notFound(handle.name));

/**
 * An address that plays a video or audio file straight from the disk, or null
 * where the page has to read the file: in a browser, and on Linux, whose
 * WebKit plays no app addresses.
 */
export const diskMediaUrl = async (
	handle: FileSystemFileHandle
): Promise<string | null> => {
	const file = diskFile(handle);
	const convert = (window as TauriWindow).__TAURI_INTERNALS__?.convertFileSrc;
	if (!(file && convert) || LINUX.test(navigator.userAgent)) {
		return null;
	}
	return convert(await file.run<string>("file_media"), "asset");
};

/** A folder the user opened in the desktop app. */
export interface DiskFolder {
	id: string;
	name: string;
	/** Where it is on disk. */
	path: string;
}

export const diskRoot = ({ id, name }: DiskFolder): FileSystemDirectoryHandle =>
	new DiskDir(id, "", name) as unknown as FileSystemDirectoryHandle;

/** The folders on the list, and the id of the one open last (null for Ground's own pages). */
export const diskFolders = () =>
	invoke<{ current: string | null; folders: DiskFolder[] }>("folder_all");

/** Shows the system folder picker; null when the user cancels. */
export const pickDiskFolder = () =>
	invoke<{ added: boolean; folder: DiskFolder } | null>("folder_pick");

/** The folder to open at the next start; null for Ground's own pages. */
export const rememberDiskFolder = (folder: string | null) =>
	invoke("folder_use", { folder });

/** Takes a folder off the list; its files stay. */
export const forgetDiskFolder = (folder: string) =>
	invoke("folder_forget", { folder });
