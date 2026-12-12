import {
	emptyNoteMeta,
	parseFrontMatter,
	splitFrontMatter,
} from "@ground/core/files/front-matter";
import {
	compareTitles,
	fileStemForTitle,
	nameKey,
	titleFromFile,
	uniqueStem,
} from "@ground/core/files/names";
import {
	ATTACHMENTS_DIR,
	childrenDirOf,
	dirname,
	isIgnoredPath,
	joinPath,
	NOTE_EXT,
	stemOf,
} from "@ground/core/files/paths";
import { newId } from "@ground/core/model/ids";
import { UNTITLED } from "@ground/core/model/page";
import {
	metaWithTitle,
	type PageFile,
	readPageFile,
	writePageFile,
} from "@ground/markdown/page-file";
import {
	desktopFolder,
	isDesktop,
	pickDesktopFolder,
} from "@/lib/desktop-folder";

/**
 * The workspace in the browser: a folder of Markdown files (docs/format.md)
 * through the File System Access API, or through the desktop app's own folder
 * commands. A folder the user picks is the workspace; without one, pages live
 * in the browser's private storage.
 */

export interface TreeNode {
	children: TreeNode[];
	icon: string | null;
	kind: "folder" | "page";
	/** Workspace path: `Notes/Plan.md` for a page, `Notes` for a folder. */
	path: string;
	title: string;
}

export interface Workspace {
	/** Where the files are, for the folder line: the folder name or "this browser". */
	label: string;
	local: boolean;
	root: FileSystemDirectoryHandle;
}

interface PermissionMode {
	mode: "read" | "readwrite";
}

interface PermissionedHandle extends FileSystemDirectoryHandle {
	queryPermission?: (options: PermissionMode) => Promise<PermissionState>;
	requestPermission?: (options: PermissionMode) => Promise<PermissionState>;
}

interface DirectoryPickerWindow extends Window {
	showDirectoryPicker?: (options?: {
		id?: string;
		mode?: "read" | "readwrite";
	}) => Promise<FileSystemDirectoryHandle>;
}

const BROWSER_DIR = "Ground";
const DB_NAME = "ground-app";
const STORE = "handles";
const FOLDER_KEY = "folder";

/** Whether this browser can open a folder on disk. */
export const canOpenFolder = (): boolean =>
	typeof window !== "undefined" &&
	(isDesktop() ||
		typeof (window as DirectoryPickerWindow).showDirectoryPicker ===
			"function");

const entriesOf = (
	dir: FileSystemDirectoryHandle
): AsyncIterable<[string, FileSystemHandle]> =>
	(
		dir as unknown as {
			entries: () => AsyncIterable<[string, FileSystemHandle]>;
		}
	).entries();

const openDb = (): Promise<IDBDatabase> =>
	new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(STORE);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

const storeRequest = async <T>(
	mode: IDBTransactionMode,
	run: (store: IDBObjectStore) => IDBRequest
): Promise<T> => {
	const db = await openDb();
	try {
		return await new Promise<T>((resolve, reject) => {
			const request = run(db.transaction(STORE, mode).objectStore(STORE));
			request.onsuccess = () => resolve(request.result as T);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
};

const savedFolder = (): Promise<PermissionedHandle | undefined> =>
	storeRequest("readonly", (store) => store.get(FOLDER_KEY));

const saveFolder = (handle: FileSystemDirectoryHandle | null) =>
	storeRequest("readwrite", (store) =>
		handle ? store.put(handle, FOLDER_KEY) : store.delete(FOLDER_KEY)
	);

const browserWorkspace = async (): Promise<Workspace> => {
	const origin = await navigator.storage.getDirectory();
	const root = await origin.getDirectoryHandle(BROWSER_DIR, { create: true });
	return {
		label: isDesktop() ? "this app" : "this browser",
		local: false,
		root,
	};
};

const folderWorkspace = (root: FileSystemDirectoryHandle): Workspace => ({
	label: root.name,
	local: true,
	root,
});

export type Startup =
	| { kind: "ready"; workspace: Workspace }
	/** A folder was open last time; the browser asks again before reading it. */
	| { kind: "reopen"; name: string; fallback: Workspace };

/** The folder from last time when the browser still allows it, else browser storage. */
export const startWorkspace = async (): Promise<Startup> => {
	if (isDesktop()) {
		const root = await desktopFolder().catch(() => null);
		return {
			kind: "ready",
			workspace: root ? folderWorkspace(root) : await browserWorkspace(),
		};
	}
	const fallback = await browserWorkspace();
	const handle = await savedFolder().catch(() => undefined);
	if (!handle) {
		return { kind: "ready", workspace: fallback };
	}
	const state = await handle.queryPermission?.({ mode: "readwrite" });
	if (state === "granted") {
		return { kind: "ready", workspace: folderWorkspace(handle) };
	}
	return { fallback, kind: "reopen", name: handle.name };
};

/** Asks again for the folder from last time. Must run from a click. */
export const reopenFolder = async (): Promise<Workspace | null> => {
	const handle = await savedFolder();
	if (!handle) {
		return null;
	}
	const state = await handle.requestPermission?.({ mode: "readwrite" });
	return state === "granted" ? folderWorkspace(handle) : null;
};

/** Lets the user pick a folder of Markdown files and remembers it. */
export const openFolder = async (): Promise<Workspace | null> => {
	if (isDesktop()) {
		const root = await pickDesktopFolder();
		return root ? folderWorkspace(root) : null;
	}
	const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
	if (!picker) {
		return null;
	}
	try {
		const root = await picker({ id: "ground", mode: "readwrite" });
		await saveFolder(root);
		return folderWorkspace(root);
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") {
			return null;
		}
		throw error;
	}
};

/** Goes back to pages kept in this browser and forgets the folder. */
export const closeFolder = async (): Promise<Workspace> => {
	await saveFolder(null);
	return browserWorkspace();
};

const segmentsOf = (path: string): string[] =>
	path.split("/").filter((segment) => segment !== "");

const dirAt = async (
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

const fileAt = async (
	root: FileSystemDirectoryHandle,
	path: string,
	create = false
): Promise<FileSystemFileHandle> => {
	const dir = await dirAt(root, dirname(path), create);
	return dir.getFileHandle(path.split("/").at(-1) ?? "", { create });
};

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

const hasPages = (nodes: TreeNode[]): boolean =>
	nodes.some((node) => node.kind === "page" || hasPages(node.children));

const pageHeader = async (
	handle: FileSystemFileHandle,
	stem: string
): Promise<{ icon: string | null; title: string }> => {
	const text = await (await handle.getFile()).text();
	const { meta } = parseFrontMatter(splitFrontMatter(text).yaml);
	return { icon: meta.icon, title: titleFromFile(stem, meta.title) };
};

const scanDir = async (
	dir: FileSystemDirectoryHandle,
	path: string
): Promise<TreeNode[]> => {
	const notes = new Map<string, FileSystemFileHandle>();
	const dirs = new Map<string, FileSystemDirectoryHandle>();
	const noteKeys = new Set<string>();
	for await (const [name, handle] of entriesOf(dir)) {
		const entryPath = joinPath(path, name);
		if (isIgnoredPath(entryPath) || entryPath === ATTACHMENTS_DIR) {
			continue;
		}
		if (handle.kind === "directory") {
			dirs.set(name, handle as FileSystemDirectoryHandle);
		} else if (name.toLowerCase().endsWith(NOTE_EXT)) {
			const stem = name.slice(0, -NOTE_EXT.length);
			notes.set(stem, handle as FileSystemFileHandle);
			noteKeys.add(nameKey(stem));
		}
	}
	const dirKeys = new Map(
		[...dirs].map(([name, handle]) => [nameKey(name), { handle, name }])
	);
	const pages = [...notes].map(async ([stem, handle]): Promise<TreeNode> => {
		const notePath = joinPath(path, `${stem}${NOTE_EXT}`);
		const childDir = dirKeys.get(nameKey(stem));
		const [header, children] = await Promise.all([
			pageHeader(handle, stem),
			childDir ? scanDir(childDir.handle, joinPath(path, childDir.name)) : [],
		]);
		return { children, kind: "page", path: notePath, ...header };
	});
	const folders = [...dirs]
		.filter(([name]) => !noteKeys.has(nameKey(name)))
		.map(
			async ([name, handle]): Promise<TreeNode> => ({
				children: await scanDir(handle, joinPath(path, name)),
				icon: null,
				kind: "folder",
				path: joinPath(path, name),
				title: name,
			})
		);
	const nodes = await Promise.all([...pages, ...folders]);
	return nodes
		.filter((node) => node.kind === "page" || hasPages(node.children))
		.sort((left, right) => compareTitles(left.title, right.title));
};

/** Every page and folder of the workspace, as the sidebar shows them. */
export const scanWorkspace = (workspace: Workspace): Promise<TreeNode[]> =>
	scanDir(workspace.root, "");

/** Note stems already used in a directory, by `nameKey`. */
const takenStems = async (
	dir: FileSystemDirectoryHandle,
	except?: string
): Promise<Set<string>> => {
	const taken = new Set<string>();
	for await (const [name, handle] of entriesOf(dir)) {
		const stem =
			handle.kind === "file" && name.toLowerCase().endsWith(NOTE_EXT)
				? name.slice(0, -NOTE_EXT.length)
				: name;
		if (stem !== except) {
			taken.add(nameKey(stem));
		}
	}
	return taken;
};

/** The directory new pages go in: the workspace root, a folder, or a page's own folder. */
const pageDirOf = (parent: TreeNode | null): string => {
	if (!parent) {
		return "";
	}
	return parent.kind === "page" ? childrenDirOf(parent.path) : parent.path;
};

/** Creates an empty page under `parent` (or at the top), named `title` if given, and returns its path. */
export const createPage = async (
	workspace: Workspace,
	parent: TreeNode | null,
	title?: string
): Promise<string> => {
	const dirPath = pageDirOf(parent);
	const dir = await dirAt(workspace.root, dirPath, true);
	const clean = title?.trim() ?? "";
	const stem = uniqueStem(
		clean ? fileStemForTitle(clean) : UNTITLED,
		await takenStems(dir)
	);
	const created = {
		...emptyNoteMeta(),
		created: new Date().toISOString(),
		id: newId(),
	};
	const meta = clean ? metaWithTitle(created, clean, stem) : created;
	const path = joinPath(dirPath, `${stem}${NOTE_EXT}`);
	await writeText(
		workspace.root,
		path,
		writePageFile({
			meta,
			props: {},
			value: [{ children: [{ text: "" }], type: "p" }],
		})
	);
	return path;
};

export interface OpenedPage {
	file: PageFile;
	path: string;
	text: string;
	title: string;
}

/** Reads a page; `childTitles` turns links to its subpages into subpage blocks. */
export const openPage = async (
	workspace: Workspace,
	path: string,
	childTitles: readonly string[]
): Promise<OpenedPage> => {
	const text = await readText(workspace.root, path);
	const children = new Set(childTitles);
	const file = readPageFile(text, {
		isChildPage: (title) => children.has(title),
		stem: stemOf(path),
	});
	return { file, path, text, title: file.title ?? stemOf(path) };
};

/** The file text for a page body, keeping its front matter and line endings. */
export const pageText = (page: OpenedPage, value: PageFile["value"]): string =>
	writePageFile(
		{
			meta: page.file.frontMatter.meta,
			props: page.file.frontMatter.props,
			value,
		},
		{ previous: page.file }
	);

const copyDir = async (
	from: FileSystemDirectoryHandle,
	to: FileSystemDirectoryHandle
): Promise<void> => {
	for await (const [name, handle] of entriesOf(from)) {
		if (handle.kind === "directory") {
			await copyDir(
				handle as FileSystemDirectoryHandle,
				await to.getDirectoryHandle(name, { create: true })
			);
		} else {
			const file = await (handle as FileSystemFileHandle).getFile();
			const target = await to.getFileHandle(name, { create: true });
			const writable = await target.createWritable();
			await writable.write(file);
			await writable.close();
		}
	}
};

/**
 * Renames a page: the file, its `title:` when the name cannot hold the title,
 * and its folder of subpages. Returns the new path.
 */
export const renamePage = async (
	workspace: Workspace,
	page: OpenedPage,
	value: PageFile["value"],
	title: string
): Promise<OpenedPage> => {
	const clean = title.trim() || UNTITLED;
	const oldStem = stemOf(page.path);
	const dirPath = dirname(page.path);
	const dir = await dirAt(workspace.root, dirPath);
	const wanted = fileStemForTitle(clean);
	const stem =
		nameKey(wanted) === nameKey(oldStem)
			? wanted
			: uniqueStem(wanted, await takenStems(dir, oldStem));
	const meta = metaWithTitle(page.file.frontMatter.meta, clean, stem);
	const text = writePageFile(
		{ meta, props: page.file.frontMatter.props, value },
		{ previous: page.file }
	);
	const path = joinPath(dirPath, `${stem}${NOTE_EXT}`);
	if (stem === oldStem) {
		await writeText(workspace.root, path, text);
	} else {
		const children = await dir.getDirectoryHandle(oldStem).catch(() => null);
		const temp = `.${oldStem}.renaming-${newId()}${NOTE_EXT}`;
		// Write the new file before removing the old one, so a failure loses nothing.
		await writeText(workspace.root, joinPath(dirPath, temp), text);
		await dir.removeEntry(`${oldStem}${NOTE_EXT}`);
		await writeText(workspace.root, path, text);
		await dir.removeEntry(temp);
		// A change of case only keeps the folder: it is the same folder on Windows and macOS.
		if (children && nameKey(stem) !== nameKey(oldStem)) {
			await copyDir(
				children,
				await dir.getDirectoryHandle(stem, { create: true })
			);
			await dir.removeEntry(oldStem, { recursive: true });
		}
	}
	const file = readPageFile(text, { stem });
	return { file, path, text, title: file.title ?? stem };
};

/** A blob URL for a file a page links to (images, attachments), or null. */
export const fileUrl = async (
	workspace: Workspace,
	pagePath: string,
	url: string
): Promise<string | null> => {
	const decoded = decodeURIComponent(url.split("#")[0] ?? "");
	const candidates = decoded.startsWith("/")
		? [decoded.slice(1)]
		: [joinPath(dirname(pagePath), decoded), decoded];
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
			return URL.createObjectURL(await handle.getFile());
		} catch {
			// Try the next place the link can point to.
		}
	}
	return null;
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
