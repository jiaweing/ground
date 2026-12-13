import { joinPath } from "@ground/core/files/paths";

/**
 * A folder on disk in the desktop app. The Tauri shell (src-tauri/src/folder.rs)
 * reads and writes inside the folder the user picked; these handles give the
 * rest of the app the same shape as the browser's File System Access handles.
 */

interface TauriWindow extends Window {
	__TAURI_INTERNALS__?: {
		invoke: <T>(
			command: string,
			args?: Record<string, unknown> | Uint8Array,
			options?: { headers: Record<string, string> }
		) => Promise<T>;
	};
}

const PATH_SEPARATOR = /[\\/]/;

const IMAGE_TYPES: Record<string, string> = {
	gif: "image/gif",
	jpeg: "image/jpeg",
	jpg: "image/jpeg",
	png: "image/png",
	svg: "image/svg+xml",
	webp: "image/webp",
};

/** Whether this page runs inside the desktop app. */
export const isDesktop = (): boolean =>
	typeof window !== "undefined" &&
	(window as TauriWindow).__TAURI_INTERNALS__ !== undefined;

const MOBILE = /Android|iPhone|iPad/i;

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

const stat = (path: string) =>
	invoke<"dir" | "file" | null>("folder_stat", { path });

const typeOf = (name: string): string =>
	IMAGE_TYPES[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "";

class DiskFile {
	readonly kind = "file";
	readonly name: string;
	readonly #path: string;

	constructor(path: string, name: string) {
		this.#path = path;
		this.name = name;
	}

	async getFile(): Promise<File> {
		const bytes = await invoke<ArrayBuffer>("folder_read", {
			path: this.#path,
		});
		return new File([bytes], this.name, { type: typeOf(this.name) });
	}

	createWritable() {
		const parts: BlobPart[] = [];
		const path = this.#path;
		return Promise.resolve({
			close: async () => {
				const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
				await invoke("folder_write", bytes, {
					headers: { "x-path": encodeURIComponent(path) },
				});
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
	readonly #path: string;

	constructor(path: string, name: string) {
		this.#path = path;
		this.name = name;
	}

	async getDirectoryHandle(
		name: string,
		options?: { create?: boolean }
	): Promise<DiskDir> {
		const path = joinPath(this.#path, name);
		const kind = await stat(path);
		if (kind === "file") {
			throw mismatch(name);
		}
		if (!kind) {
			if (!options?.create) {
				throw notFound(name);
			}
			await invoke("folder_mkdir", { path });
		}
		return new DiskDir(path, name);
	}

	async getFileHandle(
		name: string,
		options?: { create?: boolean }
	): Promise<DiskFile> {
		const path = joinPath(this.#path, name);
		const kind = await stat(path);
		if (kind === "dir") {
			throw mismatch(name);
		}
		if (!kind) {
			if (!options?.create) {
				throw notFound(name);
			}
			await invoke("folder_write", new Uint8Array(), {
				headers: { "x-path": encodeURIComponent(path) },
			});
		}
		return new DiskFile(path, name);
	}

	async *entries(): AsyncGenerator<[string, DiskDir | DiskFile]> {
		const list = await invoke<{ dir: boolean; name: string }[]>("folder_list", {
			path: this.#path,
		});
		for (const { dir, name } of list) {
			const path = joinPath(this.#path, name);
			yield [name, dir ? new DiskDir(path, name) : new DiskFile(path, name)];
		}
	}

	async removeEntry(
		name: string,
		options?: { recursive?: boolean }
	): Promise<void> {
		await invoke("folder_remove", {
			path: joinPath(this.#path, name),
			recursive: options?.recursive ?? false,
		});
	}
}

const rootOf = (fullPath: string): FileSystemDirectoryHandle =>
	new DiskDir(
		"",
		fullPath.split(PATH_SEPARATOR).filter(Boolean).at(-1) ?? fullPath
	) as unknown as FileSystemDirectoryHandle;

/** The folder open last time, if it is still there. */
export const desktopFolder =
	async (): Promise<FileSystemDirectoryHandle | null> => {
		const path = await invoke<string | null>("folder_current");
		return path ? rootOf(path) : null;
	};

/** Shows the system folder picker; null when the user cancels. */
export const pickDesktopFolder =
	async (): Promise<FileSystemDirectoryHandle | null> => {
		const path = await invoke<string | null>("folder_pick");
		return path ? rootOf(path) : null;
	};
