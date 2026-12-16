import { attachmentFileName, nameKey } from "@ground/core/files/names";
import {
	ATTACHMENTS_DIR,
	childrenDirOf,
	dirname,
	isIgnoredPath,
	joinPath,
	TRASH_DIR,
} from "@ground/core/files/paths";
import type { TreeNode } from "@ground/core/files/tree";
import type { ScanOptions } from "@/lib/desktop-folder";
import { entriesOf, scanTree } from "@/lib/scan";

/**
 * The files of a workspace: a folder of Markdown files (docs/format.md)
 * through the File System Access API, or through the desktop app's own folder
 * commands. Which workspaces there are is in workspaces.ts, and changing pages
 * is in pages.ts.
 */

export type { TreeNode } from "@ground/core/files/tree";

export interface Workspace {
	/** What the workspace keeps on this device is kept under this: "" for Ground's own pages, else the folder's id. */
	id: string;
	/** Where the files are, for the folder line: the folder name or "this browser". */
	label: string;
	/** Whether it is a folder the user opened. */
	local: boolean;
	root: FileSystemDirectoryHandle;
}

export const segmentsOf = (path: string): string[] =>
	path.split("/").filter((segment) => segment !== "");

export const dirAt = async (
	root: FileSystemDirectoryHandle,
	path: string,
	create = false
): Promise<FileSystemDirectoryHandle> => {
	let dir = root;
	for (const segment of segmentsOf(path)) {
		// biome-ignore lint/performance/noAwaitInLoops: each folder is inside the one before
		dir = await dir.getDirectoryHandle(segment, { create });
	}
	return dir;
};

export const fileAt = async (
	root: FileSystemDirectoryHandle,
	path: string,
	create = false
): Promise<FileSystemFileHandle> => {
	const dir = await dirAt(root, dirname(path), create);
	return dir.getFileHandle(path.split("/").at(-1) ?? "", { create });
};

/** The file at `path` of the workspace. */
export const fileHandle = (
	workspace: Workspace,
	path: string
): Promise<FileSystemFileHandle> => fileAt(workspace.root, path);

/** Whether the workspace has a file at `path`. */
export const hasFile = (workspace: Workspace, path: string): Promise<boolean> =>
	fileAt(workspace.root, path).then(
		() => true,
		() => false
	);

export const readText = async (
	root: FileSystemDirectoryHandle,
	path: string
): Promise<string> => (await (await fileAt(root, path)).getFile()).text();

export const writeText = async (
	root: FileSystemDirectoryHandle,
	path: string,
	data: Blob | string
): Promise<void> => {
	const handle = await fileAt(root, path, true);
	const writable = await handle.createWritable();
	await writable.write(data);
	await writable.close();
};

/** Every page and folder of the workspace, as the sidebar shows them. */
export const scanWorkspace = (
	workspace: Workspace,
	options?: ScanOptions
): Promise<TreeNode[]> => scanTree(workspace.root, options);

/** The titles under a page that its links can name: pages and folders, not files. */
export const subpageTitles = (node: TreeNode | null): string[] =>
	(node?.children ?? [])
		.filter((child) => child.kind !== "file")
		.map((child) => child.title);

/** The open file, when what is open is not a page or a folder. */
export const openFileOf = (node: TreeNode | null): TreeNode | null =>
	node?.kind === "file" ? node : null;

/** Where a page goes: a page or a folder. */
export type Parent = Pick<TreeNode, "kind" | "path">;

/** The directory new pages go in: the workspace root, a folder, or a page's own folder. */
export const pageDirOf = (parent: Parent | null): string => {
	if (!parent) {
		return "";
	}
	return parent.kind === "page" ? childrenDirOf(parent.path) : parent.path;
};

/** Copies an image into attachments/ and gives its workspace path, for an icon or cover. */
export const saveImage = async (
	workspace: Workspace,
	file: File
): Promise<string> =>
	joinPath(ATTACHMENTS_DIR, await saveAttachment(workspace, file));

/** Pages in the trash, with paths inside `.trash/`. */
export const scanTrash = async (workspace: Workspace): Promise<TreeNode[]> => {
	const trash = await workspace.root
		.getDirectoryHandle(TRASH_DIR)
		.catch(() => null);
	return trash ? scanTree(trash) : [];
};

/** The trashed pages to list: the top page of each trashed branch. */
export const trashedPages = (nodes: TreeNode[]): TreeNode[] =>
	nodes.flatMap((node) =>
		node.kind === "page" ? [node] : trashedPages(node.children)
	);

/** The path in a link, with its `%20`s read; as written when they are not valid. */
const decodedPath = (url: string): string => {
	const path = url.split("#")[0] ?? "";
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
};

/** The file a page links to (images, attachments) and where it is, or null. */
export const findFile = async (
	workspace: Workspace,
	pagePath: string,
	url: string
): Promise<{ handle: FileSystemFileHandle; path: string } | null> => {
	const decoded = decodedPath(url);
	// Beside the page, from the workspace root, then the attachments folder,
	// where `![[cover.png]]` finds a file added in Ground.
	const candidates = decoded.startsWith("/")
		? [decoded.slice(1)]
		: [
				joinPath(dirname(pagePath), decoded),
				decoded,
				joinPath(ATTACHMENTS_DIR, decoded),
			];
	for (const candidate of candidates) {
		const parts: string[] = [];
		for (const segment of segmentsOf(candidate)) {
			if (segment === "..") {
				parts.pop();
			} else if (segment !== ".") {
				parts.push(segment);
			}
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: the first place that has the file wins
			const handle = await fileAt(workspace.root, parts.join("/"));
			return { handle, path: parts.join("/") };
		} catch {
			// Try the next place the link can point to.
		}
	}
	return null;
};

/** A blob URL for a file a page links to (images, attachments), or null. */
export const fileUrl = async (
	workspace: Workspace,
	pagePath: string,
	url: string
): Promise<string | null> => {
	const found = await findFile(workspace, pagePath, url);
	const file = await found?.handle.getFile().catch(() => null);
	return file ? URL.createObjectURL(file) : null;
};

/** Every file in the workspace, as workspace paths, skipping `.git`, `.ground` and other dot folders. */
export const listFiles = async (
	root: FileSystemDirectoryHandle,
	path = ""
): Promise<string[]> => {
	const found: string[] = [];
	for await (const [name, handle] of entriesOf(root)) {
		const entryPath = joinPath(path, name);
		if (isIgnoredPath(entryPath)) {
			continue;
		}
		if (handle.kind === "directory") {
			found.push(
				...(await listFiles(handle as FileSystemDirectoryHandle, entryPath))
			);
		} else {
			found.push(entryPath);
		}
	}
	return found;
};

/** The names at the top of the workspace: pages, folders and files. */
export const topNames = async (workspace: Workspace): Promise<string[]> => {
	const names: string[] = [];
	for await (const [name] of entriesOf(workspace.root)) {
		names.push(name);
	}
	return names;
};

/** A workspace file as it is on disk, or null when it is not there. */
export const readFile = (
	root: FileSystemDirectoryHandle,
	path: string
): Promise<File | null> =>
	fileAt(root, path).then(
		(handle) => handle.getFile(),
		() => null
	);

/** Attachments save one at a time, so two pasted at once get different names. */
let attaching: Promise<unknown> = Promise.resolve();

/**
 * Saves a file dropped or pasted into a page to `attachments/` under its own
 * name, or "cover 1.png" when "cover.png" is taken (docs/format.md,
 * Attachments). Returns the name to embed, as in `![[cover.png]]`.
 */
export const saveAttachment = (
	workspace: Workspace,
	file: File
): Promise<string> => {
	const run = attaching.then(async () => {
		const dir = await workspace.root.getDirectoryHandle(ATTACHMENTS_DIR, {
			create: true,
		});
		const taken = new Set<string>();
		for await (const [name] of entriesOf(dir)) {
			taken.add(nameKey(name));
		}
		const name = attachmentFileName(file.name || "image.png", taken);
		await writeText(dir, name, file);
		return name;
	});
	attaching = run.catch(() => undefined);
	return run;
};
