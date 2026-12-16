import type { TreeNode } from "@/lib/workspace";

/**
 * The page list of each workspace as Ground last saw it, so a big folder
 * opens without waiting for it to be read again. The folder stays the source
 * of truth: the view reads it right after it opened (workspace-view.tsx).
 */

export interface PageList {
	nodes: TreeNode[];
	trash: TreeNode[];
}

const DB_NAME = "ground-pages";
const STORE = "lists";

/** A list kept by a version of Ground with other keys is not used. */
const KEYS: Record<keyof TreeNode, true> = {
	children: true,
	database: true,
	icon: true,
	kind: true,
	order: true,
	path: true,
	title: true,
};
const SHAPE = Object.keys(KEYS).join();

interface Kept {
	list: string;
	shape: string;
}

const openDb = (): Promise<IDBDatabase> =>
	new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(STORE);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

const inStore = async <T>(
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

/** What is kept for each workspace, so the same list is not written again. */
const kept = new Map<string, string>();

/** The list of a workspace opened before, or null. */
export const rememberedPages = async (id: string): Promise<PageList | null> => {
	try {
		const found = await inStore<Kept | undefined>("readonly", (store) =>
			store.get(id)
		);
		if (found?.shape !== SHAPE) {
			return null;
		}
		kept.set(id, found.list);
		return JSON.parse(found.list) as PageList;
	} catch {
		return null;
	}
};

/** Keeps the list for the next time the workspace opens. */
export const rememberPages = async (
	id: string,
	{ nodes, trash }: PageList
): Promise<void> => {
	const list = JSON.stringify({ nodes, trash });
	if (kept.get(id) === list) {
		return;
	}
	const next: Kept = { list, shape: SHAPE };
	await inStore("readwrite", (store) => store.put(next, id));
	kept.set(id, list);
};

export const forgetPages = async (id: string): Promise<void> => {
	kept.delete(id);
	await inStore("readwrite", (store) => store.delete(id));
};
