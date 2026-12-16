import {
	diskFolders,
	diskRoot,
	forgetDiskFolder,
	isDesktop,
	isMobileApp,
	pickDiskFolder,
	rememberDiskFolder,
} from "@/lib/desktop-folder";
import { forgetPages } from "@/lib/remembered-pages";
import type { Workspace } from "@/lib/workspace";

/**
 * The workspaces (docs/design/app-ui.md, Workspaces): Ground's own pages, and
 * each folder the user opened. The desktop app keeps the list in its shell;
 * the browser keeps the folders' handles in IndexedDB and asks for permission
 * again when it has to.
 */

export interface WorkspaceEntry {
	/** "" for Ground's own pages, else the folder's name, with a number when another folder has it. */
	id: string;
	name: string;
	/** Where the folder is on disk. The browser does not say. */
	path: string | null;
}

export const OWN_PAGES: WorkspaceEntry = { id: "", name: "Ground", path: null };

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

/** A folder the browser app has a handle to. */
interface SavedFolder {
	handle: PermissionedHandle;
	id: string;
	/** Off the list, but still known, so the folder gets its id back when it is opened again. */
	removed: boolean;
}

const BROWSER_DIR = "Ground";
const DB_NAME = "ground-app";
const STORE = "handles";
const FOLDERS_KEY = "folders";
/** Where the one open folder was kept before there could be several. */
const OLD_FOLDER_KEY = "folder";
/** The id of the workspace open last, in the browser. */
const CURRENT_KEY = "ground:workspace";

/** Whether this browser can open a folder on disk. The phone app has no folder picker. */
export const canOpenFolder = (): boolean =>
	typeof window !== "undefined" &&
	(isDesktop()
		? !isMobileApp()
		: typeof (window as DirectoryPickerWindow).showDirectoryPicker ===
			"function");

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

const saveFolders = (folders: SavedFolder[]) =>
	storeRequest("readwrite", (store) => store.put(folders, FOLDERS_KEY));

const savedFolders = async (): Promise<SavedFolder[]> => {
	const folders = await storeRequest<SavedFolder[] | undefined>(
		"readonly",
		(store) => store.get(FOLDERS_KEY)
	);
	if (folders) {
		return folders;
	}
	const old = await storeRequest<PermissionedHandle | undefined>(
		"readonly",
		(store) => store.get(OLD_FOLDER_KEY)
	);
	if (!old) {
		return [];
	}
	const moved = [{ handle: old, id: old.name, removed: false }];
	await saveFolders(moved);
	localStorage.setItem(CURRENT_KEY, old.name);
	await storeRequest("readwrite", (store) => store.delete(OLD_FOLDER_KEY));
	return moved;
};

/** The folders' handles, so a click can ask for permission without a wait before it. */
let handles = new Map<string, PermissionedHandle>();

const entryOf = ({ handle, id }: SavedFolder): WorkspaceEntry => ({
	id,
	name: handle.name,
	path: null,
});

/** Every workspace, and the id of the one open last. */
export const listWorkspaces = async (): Promise<{
	current: string;
	entries: WorkspaceEntry[];
}> => {
	if (isDesktop()) {
		const { current, folders } = await diskFolders();
		return {
			current: current ?? OWN_PAGES.id,
			// The phone app's pages are in the one folder its shell lists.
			entries: isMobileApp() ? folders : [OWN_PAGES, ...folders],
		};
	}
	const folders = (await savedFolders().catch(() => [])).filter(
		({ removed }) => !removed
	);
	handles = new Map(folders.map(({ handle, id }) => [id, handle]));
	return {
		current: localStorage.getItem(CURRENT_KEY) ?? OWN_PAGES.id,
		entries: [OWN_PAGES, ...folders.map(entryOf)],
	};
};

/** A name no folder has as its id yet: `Notes`, then `Notes 2`. */
const freeId = (name: string, folders: SavedFolder[]): string => {
	const taken = new Set(folders.map((folder) => folder.id));
	let id = name;
	for (let count = 2; taken.has(id); count += 1) {
		id = `${name} ${count}`;
	}
	return id;
};

const findSame = async (
	handle: FileSystemDirectoryHandle,
	folders: SavedFolder[]
): Promise<SavedFolder | undefined> => {
	const same = await Promise.all(
		folders.map((folder) => folder.handle.isSameEntry(handle))
	);
	return folders[same.indexOf(true)];
};

/**
 * Lets the user pick a folder of Markdown files and puts it on the list. Null
 * when they cancel; `added` is false for a folder that was on it already.
 */
export const pickWorkspace = async (): Promise<{
	added: boolean;
	entry: WorkspaceEntry;
} | null> => {
	if (isDesktop()) {
		const picked = await pickDiskFolder();
		return picked && { added: picked.added, entry: picked.folder };
	}
	const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
	if (!picker) {
		return null;
	}
	let handle: FileSystemDirectoryHandle;
	try {
		handle = await picker({ id: "ground", mode: "readwrite" });
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") {
			return null;
		}
		throw error;
	}
	const folders = await savedFolders();
	const known = await findSame(handle, folders);
	const folder = {
		handle,
		id: known?.id ?? freeId(handle.name, folders),
		removed: false,
	};
	await saveFolders(
		known
			? folders.map((other) => (other === known ? folder : other))
			: [...folders, folder]
	);
	handles.set(folder.id, handle);
	return { added: known?.removed ?? true, entry: entryOf(folder) };
};

const ownPages = async (): Promise<Workspace> => {
	const origin = await navigator.storage.getDirectory();
	const root = await origin.getDirectoryHandle(BROWSER_DIR, { create: true });
	return {
		id: OWN_PAGES.id,
		label: isDesktop() ? "this app" : "this browser",
		local: false,
		root,
	};
};

/**
 * The files of a workspace on the list. Fails with `NotAllowedError` while the
 * browser does not let Ground use the folder; `ask` asks the user, and only
 * works from a click.
 */
export const openWorkspace = async (
	entry: WorkspaceEntry,
	ask: boolean
): Promise<Workspace> => {
	const { id, name, path } = entry;
	if (id === OWN_PAGES.id) {
		return ownPages();
	}
	if (path !== null) {
		return { id, label: name, local: true, root: diskRoot({ id, name, path }) };
	}
	const root = handles.get(id);
	if (!root) {
		throw new DOMException(`${name} is not on the list`, "NotFoundError");
	}
	const mode: PermissionMode = { mode: "readwrite" };
	let state = (await root.queryPermission?.(mode)) ?? "granted";
	if (state !== "granted" && ask) {
		state = (await root.requestPermission?.(mode)) ?? "granted";
	}
	if (state !== "granted") {
		throw new DOMException(`${name} is not allowed`, "NotAllowedError");
	}
	return { id, label: name, local: true, root };
};

/** Opens this workspace at the next start. */
export const rememberWorkspace = async (id: string): Promise<void> => {
	if (isDesktop()) {
		await rememberDiskFolder(id === OWN_PAGES.id ? null : id);
	} else {
		localStorage.setItem(CURRENT_KEY, id);
	}
};

/** Takes a folder off the list. Its files stay where they are. */
export const forgetWorkspace = async (id: string): Promise<void> => {
	await forgetPages(id).catch(() => undefined);
	if (isDesktop()) {
		await forgetDiskFolder(id);
		return;
	}
	const folders = await savedFolders();
	await saveFolders(
		folders.map((folder) =>
			folder.id === id ? { ...folder, removed: true } : folder
		)
	);
	handles.delete(id);
	if (localStorage.getItem(CURRENT_KEY) === id) {
		localStorage.removeItem(CURRENT_KEY);
	}
};

/** What tells two workspaces with the same name apart, or null when the name is enough. */
export const placeOf = (
	entry: WorkspaceEntry,
	entries: readonly WorkspaceEntry[]
): string | null => {
	const twins = entries.filter(({ name }) => name === entry.name);
	if (twins.length < 2) {
		return null;
	}
	return entry.path ?? (entry.id === entry.name ? null : entry.id) ?? null;
};
