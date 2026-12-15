import {
	emptyNoteMeta,
	joinFrontMatter,
	type NoteMeta,
	type Props,
	parseFrontMatter,
	splitFrontMatter,
} from "@ground/core/files/front-matter";
import { writeFrontMatter } from "@ground/core/files/front-matter-write";
import {
	attachmentFileName,
	compareTitles,
	fileStemForTitle,
	nameKey,
	titleFromFile,
	uniqueStem,
} from "@ground/core/files/names";
import { compareOrder } from "@ground/core/files/order";
import {
	ATTACHMENTS_DIR,
	childrenDirOf,
	dirname,
	isIgnoredPath,
	joinPath,
	NOTE_EXT,
	stemOf,
	TRASH_DIR,
} from "@ground/core/files/paths";
import type { Block, PageValue } from "@ground/core/model/content";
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
	isMobileApp,
	pickDesktopFolder,
} from "@/lib/desktop-folder";

/**
 * The workspace in the browser: a folder of Markdown files (docs/format.md)
 * through the File System Access API, or through the desktop app's own folder
 * commands. A folder the user picks is the workspace; without one, pages live
 * in the browser's private storage.
 */

export interface TreeNode {
	/** Subpages; for a database, its rows. */
	children: TreeNode[];
	/** A database note (docs/format.md, Databases): its children are rows. */
	database: boolean;
	icon: string | null;
	kind: "folder" | "page";
	/** The `order` key: its place among siblings after a manual reorder. */
	order: string | null;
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

/** Whether this browser can open a folder on disk. The phone app has no folder picker. */
export const canOpenFolder = (): boolean =>
	typeof window !== "undefined" &&
	(isDesktop()
		? !isMobileApp()
		: typeof (window as DirectoryPickerWindow).showDirectoryPicker ===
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

const hasPages = (nodes: TreeNode[]): boolean =>
	nodes.some((node) => node.kind === "page" || hasPages(node.children));

const pageHeader = async (
	handle: FileSystemFileHandle,
	stem: string
): Promise<{
	database: boolean;
	icon: string | null;
	order: string | null;
	title: string;
}> => {
	const text = await (await handle.getFile()).text();
	const { meta } = parseFrontMatter(splitFrontMatter(text).yaml);
	return {
		database: meta.database !== null,
		icon: meta.icon,
		order: meta.order,
		title: titleFromFile(stem, meta.title),
	};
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
				database: false,
				icon: null,
				kind: "folder",
				order: null,
				path: joinPath(path, name),
				title: name,
			})
		);
	const nodes = await Promise.all([...pages, ...folders]);
	return nodes
		.filter((node) => node.kind === "page" || hasPages(node.children))
		.sort(
			(left, right) =>
				compareOrder(left.order, right.order) ||
				compareTitles(left.title, right.title)
		);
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

type Parent = Pick<TreeNode, "kind" | "path">;

/** The directory new pages go in: the workspace root, a folder, or a page's own folder. */
export const pageDirOf = (parent: Parent | null): string => {
	if (!parent) {
		return "";
	}
	return parent.kind === "page" ? childrenDirOf(parent.path) : parent.path;
};

const SUBPAGE = "page";

const subpageBlock = (title: string): Block => ({
	children: [{ text: "" }],
	type: SUBPAGE,
	value: title,
});

const isSubpage = (node: unknown): boolean =>
	typeof node === "object" &&
	node !== null &&
	(node as Block).type === SUBPAGE &&
	typeof (node as Block).value === "string";

/** Titles of the subpage blocks anywhere in a body. */
const linkedTitles = (
	blocks: readonly unknown[],
	found = new Set<string>()
): Set<string> => {
	for (const block of blocks) {
		if (isSubpage(block)) {
			found.add((block as Block).value as string);
		} else if (Array.isArray((block as Block | null)?.children)) {
			linkedTitles((block as Block).children, found);
		}
	}
	return found;
};

const isBlankBody = (value: PageValue): boolean =>
	value.length === 0 ||
	(value.length === 1 &&
		value[0]?.type === "p" &&
		value[0].children.every(
			(child) => "text" in child && (child as { text: string }).text === ""
		));

/** The body with a subpage block for each child page it does not show yet. */
const withSubpages = (
	value: PageValue,
	titles: readonly string[]
): PageValue => {
	const linked = linkedTitles(value);
	const missing = titles.filter((title) => !linked.has(title));
	if (missing.length === 0) {
		return value;
	}
	const blocks = missing.map(subpageBlock);
	return isBlankBody(value) ? blocks : [...value, ...blocks];
};

/** Maps the subpage blocks anywhere in a body; null drops the block. */
const mapSubpages = (
	value: readonly Block[],
	map: (title: string) => string | null
): Block[] =>
	value.flatMap((block): Block[] => {
		// A text leaf inside an inline element (a link) has no children.
		if (!Array.isArray(block.children)) {
			return [block];
		}
		if (isSubpage(block)) {
			const next = map(block.value as string);
			if (next === null) {
				return [];
			}
			if (next === block.value) {
				return [block];
			}
			const { url: _url, ...rest } = block;
			return [{ ...rest, value: next }];
		}
		if (block.children.some((child) => "children" in child)) {
			return [
				{ ...block, children: mapSubpages(block.children as Block[], map) },
			];
		}
		return [block];
	});

const noteOfDir = (dirPath: string): string | null =>
	dirPath === "" ? null : `${dirPath}${NOTE_EXT}`;

/**
 * Edits the subpage blocks in the page that holds `childPath`, when that
 * parent is a page and not a database. `edit` gets the parent's body with
 * its subpage blocks read, and returns the new body or null to leave it.
 */
const editParent = async (
	workspace: Workspace,
	childPath: string,
	titles: readonly string[],
	edit: (value: PageValue) => PageValue | null
): Promise<void> => {
	const parentPath = noteOfDir(dirname(childPath));
	if (!parentPath) {
		return;
	}
	const text = await readText(workspace.root, parentPath).catch(() => null);
	if (text === null) {
		return;
	}
	const known = new Set(titles);
	const file = readPageFile(text, {
		isChildPage: (title) => known.has(title),
		stem: stemOf(parentPath),
	});
	if (file.frontMatter.meta.database !== null) {
		return;
	}
	const value = edit(file.value);
	if (!value) {
		return;
	}
	await writeText(
		workspace.root,
		parentPath,
		writePageFile(
			{
				meta: file.frontMatter.meta,
				props: file.frontMatter.props,
				value,
			},
			{ previous: file }
		)
	);
};

/** Shows a new subpage in its parent page's body, at the end. */
const linkInParent = (
	workspace: Workspace,
	childPath: string,
	title: string
): Promise<void> =>
	editParent(workspace, childPath, [title], (value) =>
		linkedTitles(value).has(title) ? null : withSubpages(value, [title])
	);

/** Renames a subpage block in the parent, or removes it when `to` is null. */
const relinkInParent = (
	workspace: Workspace,
	childPath: string,
	from: string,
	to: string | null
): Promise<void> =>
	editParent(workspace, childPath, [from], (value) =>
		linkedTitles(value).has(from)
			? mapSubpages(value, (title) => (title === from ? to : title))
			: null
	);

const titleAt = async (
	workspace: Workspace,
	path: string
): Promise<string | null> => {
	const handle = await fileAt(workspace.root, path).catch(() => null);
	return handle ? (await pageHeader(handle, stemOf(path))).title : null;
};

/**
 * Creates an empty page under `parent` (or at the top), named `title` if
 * given, and returns its path and title. A subpage shows in its parent's
 * body unless `link` is false (the editor places the block itself).
 */
export const createPage = async (
	workspace: Workspace,
	parent: Parent | null,
	title?: string,
	link = true
): Promise<{ path: string; title: string }> => {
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
	const named = titleFromFile(stem, meta.title);
	if (link && parent?.kind === "page") {
		await linkInParent(workspace, path, named);
	}
	return { path, title: named };
};

export interface OpenedPage {
	file: PageFile;
	path: string;
	text: string;
	title: string;
}

/**
 * Reads a page; `childTitles` turns links to its subpages into subpage
 * blocks, and a subpage the body does not link yet shows at its end (not
 * for a database, whose children are rows).
 */
export const openPage = async (
	workspace: Workspace,
	path: string,
	childTitles: readonly string[]
): Promise<OpenedPage> => {
	const text = await readText(workspace.root, path);
	const children = new Set(childTitles);
	const read = readPageFile(text, {
		isChildPage: (title) => children.has(title),
		stem: stemOf(path),
	});
	const file =
		read.frontMatter.meta.database === null
			? { ...read, value: withSubpages(read.value, childTitles) }
			: read;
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

/**
 * The page with new front matter (icon, cover) and its body, not yet written.
 * The file is read back from the new text, so the next body save compares
 * against the new front matter and keeps it.
 */
export const pageWithMeta = (
	page: OpenedPage,
	value: PageFile["value"],
	meta: NoteMeta
): OpenedPage => {
	const text = writePageFile(
		{ meta, props: page.file.frontMatter.props, value },
		{ previous: page.file }
	);
	const read = readPageFile(text, { stem: stemOf(page.path) });
	return { ...page, file: { ...read, value }, text };
};

/** Copies an image into attachments/ and gives its workspace path, for an icon or cover. */
export const saveImage = async (
	workspace: Workspace,
	file: File
): Promise<string> =>
	joinPath(ATTACHMENTS_DIR, await saveAttachment(workspace, file));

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
	const renamed = file.title ?? stem;
	if (renamed !== page.title) {
		await relinkInParent(workspace, path, page.title, renamed);
	}
	return { file, path, text, title: renamed };
};

const copyFile = async (
	from: FileSystemFileHandle,
	dir: FileSystemDirectoryHandle,
	name: string
): Promise<void> => {
	const target = await dir.getFileHandle(name, { create: true });
	const writable = await target.createWritable();
	await writable.write(await from.getFile());
	await writable.close();
};

/**
 * Moves the note `<stem>.md` and its folder of subpages from `from` to `to`
 * as `<name>`. Copies first and removes after, so a failure loses nothing.
 */
const moveNote = async (
	from: FileSystemDirectoryHandle,
	stem: string,
	to: FileSystemDirectoryHandle,
	name: string
): Promise<void> => {
	const note = await from.getFileHandle(`${stem}${NOTE_EXT}`);
	const children = await from.getDirectoryHandle(stem).catch(() => null);
	await copyFile(note, to, `${name}${NOTE_EXT}`);
	if (children) {
		await copyDir(
			children,
			await to.getDirectoryHandle(name, { create: true })
		);
	}
	await from.removeEntry(`${stem}${NOTE_EXT}`);
	if (children) {
		await from.removeEntry(stem, { recursive: true });
	}
};

const isEmptyDir = async (dir: FileSystemDirectoryHandle): Promise<boolean> => {
	for await (const _entry of entriesOf(dir)) {
		return false;
	}
	return true;
};

/** Removes the empty folders `.trash/<dirPath>` leaves behind, deepest first. */
const pruneTrash = async (
	root: FileSystemDirectoryHandle,
	dirPath: string
): Promise<void> => {
	const segments = segmentsOf(joinPath(TRASH_DIR, dirPath));
	while (segments.length > 0) {
		const name = segments.pop() ?? "";
		// biome-ignore lint/performance/noAwaitInLoops: each folder is the parent of the one before
		const parent = await dirAt(root, segments.join("/")).catch(() => null);
		const dir = await parent?.getDirectoryHandle(name).catch(() => null);
		if (!(parent && dir && (await isEmptyDir(dir)))) {
			return;
		}
		await parent.removeEntry(name);
	}
};

/**
 * Moves a page and its subpages to `.trash/` under the same path
 * (docs/format.md, Trash). Returns its path inside the trash.
 */
export const trashPage = async (
	workspace: Workspace,
	path: string
): Promise<string> => {
	const dirPath = dirname(path);
	const stem = stemOf(path);
	const from = await dirAt(workspace.root, dirPath);
	const to = await dirAt(workspace.root, joinPath(TRASH_DIR, dirPath), true);
	const name = uniqueStem(stem, await takenStems(to));
	const title = await titleAt(workspace, path);
	await moveNote(from, stem, to, name);
	if (title) {
		await relinkInParent(workspace, path, title, null);
	}
	return joinPath(dirPath, `${name}${NOTE_EXT}`);
};

/** Pages in the trash, with paths inside `.trash/`. */
export const scanTrash = async (workspace: Workspace): Promise<TreeNode[]> => {
	const trash = await workspace.root
		.getDirectoryHandle(TRASH_DIR)
		.catch(() => null);
	return trash ? scanDir(trash, "") : [];
};

/** The trashed pages to list: the top page of each trashed branch. */
export const trashedPages = (nodes: TreeNode[]): TreeNode[] =>
	nodes.flatMap((node) =>
		node.kind === "page" ? [node] : trashedPages(node.children)
	);

/**
 * Moves a trashed page back to where it was, or to the top when its old
 * parent is gone. Returns its path in the workspace.
 */
export const restorePage = async (
	workspace: Workspace,
	trashPath: string
): Promise<string> => {
	const dirPath = dirname(trashPath);
	const stem = stemOf(trashPath);
	const from = await dirAt(workspace.root, joinPath(TRASH_DIR, dirPath));
	const parentLives =
		dirPath !== "" &&
		(await fileAt(workspace.root, `${dirPath}${NOTE_EXT}`).then(
			() => true,
			() => false
		));
	const home = dirPath
		? await dirAt(workspace.root, dirPath, parentLives).catch(() => null)
		: workspace.root;
	const to = home ?? workspace.root;
	const toPath = home ? dirPath : "";
	const name = uniqueStem(stem, await takenStems(to));
	await moveNote(from, stem, to, name);
	await pruneTrash(workspace.root, dirPath);
	const path = joinPath(toPath, `${name}${NOTE_EXT}`);
	const title = await titleAt(workspace, path);
	if (title) {
		await linkInParent(workspace, path, title);
	}
	return path;
};

/** Removes a trashed page and its subpages for good. */
export const deleteForever = async (
	workspace: Workspace,
	trashPath: string
): Promise<void> => {
	const dirPath = dirname(trashPath);
	const stem = stemOf(trashPath);
	const dir = await dirAt(workspace.root, joinPath(TRASH_DIR, dirPath));
	await dir.removeEntry(`${stem}${NOTE_EXT}`);
	await dir.removeEntry(stem, { recursive: true }).catch(() => undefined);
	await pruneTrash(workspace.root, dirPath);
};

/** One row of a database: a child note and its values by property name. */
export interface DatabaseRow {
	path: string;
	title: string;
	values: Props;
}

const CRLF = /\r\n/g;
const LF = /\n/g;
const BOM = "\uFEFF";

/**
 * A note's text with its front matter changed by `edit`. Only the front
 * matter changes: the body, the line endings and a byte order mark stay as
 * they were written.
 */
const withFrontMatter = (
	read: string,
	edit: (meta: NoteMeta, props: Props) => { meta: NoteMeta; props: Props }
): string => {
	const bom = read.startsWith(BOM) ? BOM : "";
	const raw = read.slice(bom.length);
	const crlf = raw.includes("\r\n");
	const { body, yaml } = splitFrontMatter(raw.replace(CRLF, "\n"));
	const previous = parseFrontMatter(yaml);
	const next = edit(previous.meta, previous.props);
	const text = joinFrontMatter(
		writeFrontMatter(previous, next.meta, next.props),
		body
	);
	return bom + (crlf ? text.replace(LF, "\r\n") : text);
};

/**
 * Changes a note's front matter keys (not its properties) on disk, for a note
 * that is no longer the open page, such as a database left before its view
 * edits were written. The body stays as it was written.
 */
export const setNoteMeta = async (
	workspace: Workspace,
	path: string,
	edit: (meta: NoteMeta) => NoteMeta
): Promise<void> => {
	const read = await readText(workspace.root, path);
	const text = withFrontMatter(read, (meta, props) => ({
		meta: edit(meta),
		props,
	}));
	await writeText(workspace.root, path, text);
};

/** A database's rows: the notes in its folder, in title order. */
export const readRows = async (
	workspace: Workspace,
	databasePath: string
): Promise<DatabaseRow[]> => {
	const dirPath = childrenDirOf(databasePath);
	const dir = await dirAt(workspace.root, dirPath).catch(() => null);
	if (!dir) {
		return [];
	}
	const notes: [string, FileSystemFileHandle][] = [];
	for await (const [name, handle] of entriesOf(dir)) {
		if (handle.kind === "file" && name.toLowerCase().endsWith(NOTE_EXT)) {
			notes.push([name, handle as FileSystemFileHandle]);
		}
	}
	const rows = await Promise.all(
		notes.map(async ([name, handle]): Promise<DatabaseRow> => {
			const text = (await (await handle.getFile()).text()).replace(BOM, "");
			const stem = name.slice(0, -NOTE_EXT.length);
			const { meta, props } = parseFrontMatter(
				splitFrontMatter(text.replace(CRLF, "\n")).yaml
			);
			return {
				path: joinPath(dirPath, name),
				title: titleFromFile(stem, meta.title),
				values: props,
			};
		})
	);
	return rows.sort((left, right) => compareTitles(left.title, right.title));
};

/**
 * Sets values in a row's front matter; null removes the key. Only the front
 * matter changes, so the row's body stays as it was written.
 */
export const setRowValues = async (
	workspace: Workspace,
	rowPath: string,
	changes: Props
): Promise<void> => {
	const read = await readText(workspace.root, rowPath);
	const text = withFrontMatter(read, (meta, previous) => {
		const props: Props = { ...previous };
		for (const [name, value] of Object.entries(changes)) {
			const empty =
				value === null ||
				value === "" ||
				(Array.isArray(value) && value.length === 0);
			if (empty) {
				delete props[name];
			} else {
				props[name] = value;
			}
		}
		return { meta, props };
	});
	await writeText(workspace.root, rowPath, text);
};

/** Renames a row note (and its own subpages folder); returns its new path. */
export const renameRow = async (
	workspace: Workspace,
	rowPath: string,
	title: string
): Promise<string> => {
	const page = await openPage(workspace, rowPath, []);
	const renamed = await renamePage(workspace, page, page.file.value, title);
	return renamed.path;
};

/** A blob URL for a file a page links to (images, attachments), or null. */
export const fileUrl = async (
	workspace: Workspace,
	pagePath: string,
	url: string
): Promise<string | null> => {
	const decoded = decodeURIComponent(url.split("#")[0] ?? "");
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

/** The text of a copied note: a new `id` when it had one, so the copy is a page of its own. */
const freshCopy = (text: string): string =>
	withFrontMatter(text, (meta, props) => ({
		meta: meta.id === null ? meta : { ...meta, id: newId() },
		props,
	}));

/** Copies a folder of notes, each note with a new `id`; other files as they are. */
const copyDirFresh = async (
	from: FileSystemDirectoryHandle,
	to: FileSystemDirectoryHandle
): Promise<void> => {
	const entries: [string, FileSystemHandle][] = [];
	for await (const entry of entriesOf(from)) {
		entries.push(entry);
	}
	await Promise.all(
		entries.map(async ([name, handle]) => {
			if (handle.kind === "directory") {
				return copyDirFresh(
					handle as FileSystemDirectoryHandle,
					await to.getDirectoryHandle(name, { create: true })
				);
			}
			if (name.toLowerCase().endsWith(NOTE_EXT)) {
				const file = await (handle as FileSystemFileHandle).getFile();
				return writeText(to, name, freshCopy(await file.text()));
			}
			return copyFile(handle as FileSystemFileHandle, to, name);
		})
	);
};

/**
 * Copies a page and its subpages beside it, as "Plan 1" for "Plan". The copy
 * and each subpage get a new `id`; the parent page shows the copy in its
 * body. Returns the copy's path.
 */
export const duplicatePage = async (
	workspace: Workspace,
	path: string
): Promise<string> => {
	const dirPath = dirname(path);
	const stem = stemOf(path);
	const dir = await dirAt(workspace.root, dirPath);
	const name = uniqueStem(stem, await takenStems(dir));
	const read = await readText(workspace.root, path);
	const title = titleFromFile(
		stem,
		parseFrontMatter(splitFrontMatter(read).yaml).meta.title
	);
	const copyTitle = `${title}${name.slice(stem.length)}`;
	const text = withFrontMatter(read, (meta, props) => ({
		meta: {
			...metaWithTitle(meta, copyTitle, name),
			created: new Date().toISOString(),
			id: newId(),
		},
		props,
	}));
	const copyPath = joinPath(dirPath, `${name}${NOTE_EXT}`);
	await writeText(workspace.root, copyPath, text);
	const children = await dir.getDirectoryHandle(stem).catch(() => null);
	if (children) {
		await copyDirFresh(
			children,
			await dir.getDirectoryHandle(name, { create: true })
		);
	}
	const named = await titleAt(workspace, copyPath);
	if (named) {
		await linkInParent(workspace, copyPath, named);
	}
	return copyPath;
};

/**
 * Moves a page and its subpages under `parent` (a page, a folder, or the top
 * when null). The old parent page drops its subpage block and the new one
 * shows it. A name already in use there gets a number. Returns the new path.
 */
export const movePage = async (
	workspace: Workspace,
	path: string,
	parent: Parent | null
): Promise<string> => {
	const fromPath = dirname(path);
	const toPath = pageDirOf(parent);
	if (nameKey(fromPath) === nameKey(toPath)) {
		return path;
	}
	const own = nameKey(childrenDirOf(path));
	const target = nameKey(toPath);
	if (target === own || target.startsWith(`${own}/`)) {
		throw new Error("A page cannot go inside itself.");
	}
	const stem = stemOf(path);
	const from = await dirAt(workspace.root, fromPath);
	const to = await dirAt(workspace.root, toPath, true);
	const name = uniqueStem(stem, await takenStems(to));
	const title = await titleAt(workspace, path);
	await moveNote(from, stem, to, name);
	const moved = joinPath(toPath, `${name}${NOTE_EXT}`);
	if (title) {
		await relinkInParent(workspace, path, title, null);
	}
	const named = await titleAt(workspace, moved);
	if (named) {
		await linkInParent(workspace, moved, named);
	}
	// The last subpage out leaves no empty folder behind.
	if (fromPath !== "" && (await isEmptyDir(from))) {
		const above = await dirAt(workspace.root, dirname(fromPath));
		await above.removeEntry(from.name).catch(() => undefined);
	}
	return moved;
};

/** Sets a page's `order` key; null removes it, so the page sorts by title. */
export const setPageOrder = async (
	workspace: Workspace,
	path: string,
	order: string | null
): Promise<void> => {
	const read = await readText(workspace.root, path);
	const text = withFrontMatter(read, (meta, props) => ({
		meta: { ...meta, order },
		props,
	}));
	if (text !== read) {
		await writeText(workspace.root, path, text);
	}
};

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
