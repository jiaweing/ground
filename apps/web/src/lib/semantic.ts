import { stemOf } from "@ground/core/files/paths";
import {
	type IndexedPage,
	type MeaningHit,
	pageChunks,
	rankPages,
	textHash,
	unit,
} from "@ground/core/text/chunks";
import { useSyncExternalStore } from "react";
import type { WorkerReply, WorkerRequest } from "@/lib/embed-worker";
import { scanNotes } from "@/lib/scan";
import {
	fileUrl,
	MODEL_CACHE,
	PRESETS,
	type PresetId,
	presetById,
	type SearchPreset,
} from "@/lib/search-models";
import { readText, type Workspace } from "@/lib/workspace";

/**
 * Search by meaning (docs/design/app-ui.md, AI settings > Search model): a
 * model from search-models.ts runs in a worker, page passages become vectors
 * kept in IndexedDB, and a query ranks pages by their closest passage.
 * A new model fills its own index while search keeps using the old one.
 */

export interface SearchModelState {
	/** The model search uses, once its index is built. */
	active: PresetId | null;
	downloaded: ReadonlySet<PresetId>;
	downloading: { id: PresetId; loaded: number; total: number } | null;
	error: { id: PresetId; message: string } | null;
	indexing: { done: number; id: PresetId; total: number } | null;
}

const ACTIVE_KEY = "ground:search-model";
/** "off" once the user cancels a download: Default no longer starts by itself. */
const AUTO_KEY = "ground:search-model-auto";
/** The model that downloads by itself on first start. */
const FIRST_MODEL: PresetId = "default";
const DB_NAME = "ground-search";
const STORE = "pages";
/**
 * Passages sent to the model at once. Eight together are 20 % faster, but the
 * runtime then grows to 2.9 GB instead of 1.7 GB, and never gives it back.
 */
const BATCH = 1;
/** An unused model is let go after this long: in memory it is over 1 GB. */
const IDLE_UNLOAD = 60_000;

interface StoredPage {
	chunks: { text: string; vector: Float32Array }[];
	hash: string;
	/** The file's stamp when it was read: while it is the same, the page is not read again. */
	stamp?: string;
}

let state: SearchModelState = {
	active: null,
	downloaded: new Set(),
	downloading: null,
	error: null,
	indexing: null,
};
const listeners = new Set<() => void>();

const setState = (next: Partial<SearchModelState>) => {
	state = { ...state, ...next };
	for (const listener of listeners) {
		listener();
	}
};

/** The search model state, for Settings. */
export const useSearchModel = (): SearchModelState =>
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => state,
		() => state
	);

/**
 * A model in a worker. Both start with the first `load` or `embed`, not
 * before, and end when unused for a while; the next use starts them again.
 */
class EmbedWorker {
	private idle: ReturnType<typeof setTimeout> | undefined;
	private loading: Promise<unknown> | null = null;
	private next = 0;
	private readonly onFail: ((error: unknown) => void) | undefined;
	private readonly pending = new Map<
		number,
		{
			progress?: (loaded: number, total: number) => void;
			reject: (error: Error) => void;
			resolve: (vectors: Float32Array[]) => void;
		}
	>();
	readonly preset: SearchPreset;
	private worker: Worker | null = null;

	constructor(preset: SearchPreset, onFail?: (error: unknown) => void) {
		this.preset = preset;
		this.onFail = onFail;
	}

	private start(): Worker {
		const worker = new Worker(new URL("./embed-worker.ts", import.meta.url), {
			type: "module",
		});
		worker.onmessage = (event: MessageEvent<WorkerReply>) => {
			const reply = event.data;
			const waiting = this.pending.get(reply.id);
			if (!waiting) {
				return;
			}
			if (reply.type === "progress") {
				waiting.progress?.(reply.loaded, reply.total);
				return;
			}
			this.pending.delete(reply.id);
			this.restSoon();
			if (reply.type === "error") {
				waiting.reject(new Error(reply.message));
			} else {
				waiting.resolve(reply.vectors ?? []);
			}
		};
		worker.onerror = (event) => {
			for (const waiting of this.pending.values()) {
				waiting.reject(new Error(event.message || "The search model stopped"));
			}
			this.pending.clear();
		};
		return worker;
	}

	private send(
		request:
			| Omit<Extract<WorkerRequest, { type: "embed" }>, "id">
			| Omit<Extract<WorkerRequest, { type: "load" }>, "id">,
		progress?: (loaded: number, total: number) => void
	): Promise<Float32Array[]> {
		clearTimeout(this.idle);
		this.next += 1;
		const id = this.next;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { progress, reject, resolve });
			this.worker ??= this.start();
			this.worker.postMessage({ ...request, id } as WorkerRequest);
		});
	}

	/** Ends the worker, and the memory it holds, once nothing has asked for a while. */
	private restSoon() {
		clearTimeout(this.idle);
		if (this.pending.size > 0) {
			return;
		}
		this.idle = setTimeout(() => {
			this.worker?.terminate();
			this.worker = null;
			this.loading = null;
		}, IDLE_UNLOAD);
	}

	load(progress?: (loaded: number, total: number) => void): Promise<unknown> {
		if (!this.loading) {
			const { dtype, fileName, model, pooling } = this.preset;
			this.loading = this.send(
				{ dtype, fileName, model, pooling, type: "load" },
				progress
			);
			this.loading.catch((error: unknown) => this.onFail?.(error));
		}
		return this.loading;
	}

	async embed(texts: string[]): Promise<Float32Array[]> {
		await this.load();
		const vectors = await this.send({ texts, type: "embed" });
		return vectors.map((vector) => unit(vector, this.preset.dims));
	}

	stop() {
		clearTimeout(this.idle);
		this.worker?.terminate();
		for (const waiting of this.pending.values()) {
			waiting.reject(new Error("Stopped"));
		}
		this.pending.clear();
	}
}

// IndexedDB: one record per page, keyed [workspace, model, path].

const openDb = (): Promise<IDBDatabase> =>
	new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => {
			request.result.createObjectStore(STORE);
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

let dbPromise: Promise<IDBDatabase> | null = null;
const db = (): Promise<IDBDatabase> => {
	dbPromise ??= openDb();
	return dbPromise;
};

const done = (transaction: IDBTransaction): Promise<void> =>
	new Promise((resolve, reject) => {
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
		transaction.onabort = () => reject(transaction.error);
	});

const rangeOf = (space: string, model: PresetId) =>
	IDBKeyRange.bound([space, model, ""], [space, model, "￿"]);

const readAll = async (
	space: string,
	model: PresetId
): Promise<Map<string, StoredPage>> => {
	const transaction = (await db()).transaction(STORE, "readonly");
	const store = transaction.objectStore(STORE);
	const out = new Map<string, StoredPage>();
	await new Promise<void>((resolve, reject) => {
		const request = store.openCursor(rangeOf(space, model));
		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) {
				resolve();
				return;
			}
			const key = cursor.key as [string, string, string];
			out.set(key[2], cursor.value as StoredPage);
			cursor.continue();
		};
		request.onerror = () => reject(request.error);
	});
	return out;
};

const writePages = async (
	space: string,
	model: PresetId,
	put: ReadonlyMap<string, StoredPage>,
	remove: readonly string[]
) => {
	const transaction = (await db()).transaction(STORE, "readwrite");
	const store = transaction.objectStore(STORE);
	for (const [path, page] of put) {
		store.put(page, [space, model, path]);
	}
	for (const path of remove) {
		store.delete([space, model, path]);
	}
	await done(transaction);
};

const dropModel = async (model: PresetId, keepSpace?: string) => {
	const transaction = (await db()).transaction(STORE, "readwrite");
	const store = transaction.objectStore(STORE);
	await new Promise<void>((resolve, reject) => {
		const request = store.openCursor();
		request.onsuccess = () => {
			const cursor = request.result;
			if (!cursor) {
				resolve();
				return;
			}
			const [space, owner] = cursor.key as [string, string, string];
			if (owner === model && space !== keepSpace) {
				cursor.delete();
			}
			cursor.continue();
		};
		request.onerror = () => reject(request.error);
	});
	await done(transaction);
};

/** Which index a workspace uses: its folder, or pages kept in this browser. */
const spaceOf = (workspace: Workspace): string =>
	workspace.id ? `folder:${workspace.id}` : "browser";

// The model search uses, its loaded index, and the jobs that keep it fresh.

let searcher: EmbedWorker | null = null;
let loadedIndex: { key: string; pages: Map<string, StoredPage> } | null = null;
let job: EmbedWorker | null = null;
let syncing: Promise<void> = Promise.resolve();
let started: Promise<void> | null = null;
let autoTried = false;
/** The workspace open now. */
let latest: Workspace | null = null;
/** Whether an update of the index waits for its turn. */
let queued = false;
/** Ends the update that runs, when it is for another workspace. */
let pass: { id: string; stop: AbortController } | null = null;

const activeSearcher = (): EmbedWorker | null => {
	const preset = presetById(state.active);
	if (!preset) {
		return null;
	}
	if (searcher?.preset.id !== preset.id) {
		searcher?.stop();
		searcher = new EmbedWorker(preset, (error) =>
			setState({
				error: {
					id: preset.id,
					message: error instanceof Error ? error.message : String(error),
				},
			})
		);
	}
	return searcher;
};

const indexFor = async (
	space: string,
	model: PresetId
): Promise<Map<string, StoredPage>> => {
	const key = `${space}\u0000${model}`;
	if (loadedIndex?.key !== key) {
		loadedIndex = { key, pages: await readAll(space, model) };
	}
	return loadedIndex.pages;
};

/** Passages of a page as vectors, ready to store. */
const embedPage = async (
	worker: EmbedWorker,
	path: string,
	text: string
): Promise<StoredPage> => {
	const title = stemOf(path);
	const passages = pageChunks(text);
	const inputs = passages.length > 0 ? passages : [""];
	const chunks: StoredPage["chunks"] = [];
	for (let start = 0; start < inputs.length; start += BATCH) {
		const batch = inputs.slice(start, start + BATCH);
		// biome-ignore lint/performance/noAwaitInLoops: batches run one after another to bound memory
		const vectors = await worker.embed(
			batch.map((passage) => worker.preset.doc(title, passage))
		);
		batch.forEach((passage, index) => {
			const vector = vectors[index];
			if (vector) {
				chunks.push({ text: passage || title, vector });
			}
		});
	}
	return { chunks, hash: textHash(text) };
};

/** A page's record for its file as it is now, or null when the one stored is up to date. */
const refreshPage = async (
	workspace: Workspace,
	worker: EmbedWorker,
	{ path, stamp }: { path: string; stamp: string },
	stored: StoredPage | undefined
): Promise<StoredPage | null> => {
	if (stored && stamp !== "" && stored.stamp === stamp) {
		return null;
	}
	const text = await readText(workspace.root, path).catch(() => null);
	if (text === null) {
		return null;
	}
	const page =
		stored?.hash === textHash(text)
			? stored
			: await embedPage(worker, path, text);
	return { ...page, stamp };
};

/**
 * Brings `model`'s index of the workspace up to date: new and changed pages
 * are embedded, removed pages dropped. Reports each page done. A `signal` ends
 * it early, with what was done so far kept.
 */
const indexWorkspace = async (
	workspace: Workspace,
	worker: EmbedWorker,
	{
		onProgress,
		signal,
	}: {
		onProgress?: (done: number, total: number) => void;
		signal?: AbortSignal;
	}
): Promise<Map<string, StoredPage>> => {
	const space = spaceOf(workspace);
	const model = worker.preset.id;
	const stored = await readAll(space, model);
	const notes = await scanNotes(workspace.root, { signal });
	const live = new Set(notes.map(({ path }) => path));
	const removed = [...stored.keys()].filter((path) => !live.has(path));
	let count = 0;
	onProgress?.(count, notes.length);
	let changed = new Map<string, StoredPage>();
	for (const note of notes) {
		if (signal?.aborted) {
			break;
		}
		const { path } = note;
		// biome-ignore lint/performance/noAwaitInLoops: one page at a time so progress counts up and memory stays flat
		const page = await refreshPage(workspace, worker, note, stored.get(path));
		if (page) {
			stored.set(path, page);
			changed.set(path, page);
		}
		count += 1;
		onProgress?.(count, notes.length);
		if (changed.size >= 50) {
			await writePages(space, model, changed, []);
			changed = new Map();
		}
	}
	await writePages(space, model, changed, removed);
	signal?.throwIfAborted();
	for (const path of removed) {
		stored.delete(path);
	}
	return stored;
};

/** Looks for downloaded models in the browser cache. */
export const refreshDownloaded = async (): Promise<void> => {
	if (typeof caches === "undefined") {
		return;
	}
	const cache = await caches.open(MODEL_CACHE);
	const found = new Set<PresetId>();
	await Promise.all(
		PRESETS.map(async (preset) => {
			const hits = await Promise.all(
				preset.files.map((file) => cache.match(fileUrl(preset, file)))
			);
			if (hits.every(Boolean)) {
				found.add(preset.id);
			}
		})
	);
	setState({ downloaded: found });
};

/** Starts search with the model from last time, if there was one. */
export const startSearchModel = (): Promise<void> => {
	const saved = presetById(localStorage.getItem(ACTIVE_KEY));
	setState({ active: saved?.id ?? null });
	started = refreshDownloaded().catch(() => undefined);
	return started;
};

/** True on mobile data, when the browser asks to save data, or on a very slow connection. */
const savesData = (): boolean => {
	const { connection } = navigator as Navigator & {
		connection?: { effectiveType?: string; saveData?: boolean; type?: string };
	};
	return Boolean(
		connection?.saveData ||
			connection?.type === "cellular" ||
			connection?.effectiveType?.endsWith("2g")
	);
};

/**
 * Downloads the Default model and indexes the workspace with it, so search by
 * meaning works without a trip to Settings. Called once there is a page of the
 * user's own: a first look at Ground should not cost 217 MB. Runs once per
 * visit, only while no model is in use, and not after the user cancelled a
 * download.
 */
export const autoStartModel = async (workspace: Workspace): Promise<void> => {
	await (started ?? startSearchModel());
	if (
		autoTried ||
		state.active ||
		job ||
		localStorage.getItem(AUTO_KEY) === "off" ||
		savesData()
	) {
		return;
	}
	autoTried = true;
	if (!state.downloaded.has(FIRST_MODEL)) {
		await downloadModel(FIRST_MODEL);
	}
	if (state.downloaded.has(FIRST_MODEL) && !state.active && !job) {
		await switchModel(FIRST_MODEL, workspace);
	}
};

/** Downloads a model into the browser cache. Cancel with `cancelJob`. */
export const downloadModel = async (id: PresetId): Promise<void> => {
	const preset = presetById(id);
	if (!preset || job) {
		return;
	}
	job = new EmbedWorker(preset);
	setState({ downloading: { id, loaded: 0, total: preset.size }, error: null });
	try {
		await job.load((loaded, total) =>
			setState({
				downloading: { id, loaded, total: Math.max(total, preset.size) },
			})
		);
		await refreshDownloaded();
		if (!state.downloaded.has(id)) {
			throw new Error(
				"The browser could not keep the model. Free some disk space or leave private browsing, then try again."
			);
		}
	} catch (error) {
		if (job) {
			setState({
				error: {
					id,
					message: error instanceof Error ? error.message : String(error),
				},
			});
		}
	} finally {
		job?.stop();
		job = null;
		setState({ downloading: null });
	}
};

/** Stops a download or an index build; the model in use stays. */
export const cancelJob = (): void => {
	const running = job;
	job = null;
	running?.stop();
	localStorage.setItem(AUTO_KEY, "off");
	setState({ downloading: null, indexing: null });
};

/** Indexes the workspace with a model, then makes it the one search uses. */
export const switchModel = async (
	id: PresetId,
	workspace: Workspace
): Promise<void> => {
	const preset = presetById(id);
	if (!preset || job) {
		return;
	}
	const worker = new EmbedWorker(preset);
	job = worker;
	setState({ error: null, indexing: { done: 0, id, total: 0 } });
	try {
		await worker.load();
		const pages = await indexWorkspace(workspace, worker, {
			onProgress: (count, total) => {
				if (job === worker) {
					setState({ indexing: { done: count, id, total } });
				}
			},
		});
		if (job !== worker) {
			return;
		}
		const previous = state.active;
		searcher?.stop();
		searcher = worker;
		job = null;
		loadedIndex = { key: `${spaceOf(workspace)}\u0000${id}`, pages };
		localStorage.setItem(ACTIVE_KEY, id);
		setState({ active: id, indexing: null });
		// Another workspace was opened while this one was indexed.
		if (latest && latest.id !== workspace.id) {
			syncIndex(latest);
		}
		if (previous && previous !== id) {
			await dropModel(previous);
		}
	} catch (error) {
		if (job === worker) {
			worker.stop();
			job = null;
			setState({
				error: {
					id,
					message: error instanceof Error ? error.message : String(error),
				},
				indexing: null,
			});
		}
	}
};

/**
 * Picked in Settings: downloads the model when missing, then indexes the
 * workspace with it and makes it the one search uses.
 */
export const chooseModel = async (
	id: PresetId,
	workspace: Workspace
): Promise<void> => {
	if (job || state.active === id) {
		return;
	}
	if (!state.downloaded.has(id)) {
		await downloadModel(id);
	}
	if (state.downloaded.has(id) && !job) {
		await switchModel(id, workspace);
	}
};

/** Deletes the downloaded models that search does not use. */
export const deleteOtherModels = async (): Promise<void> => {
	if (job) {
		return;
	}
	const cache = await caches.open(MODEL_CACHE);
	const others = PRESETS.filter((preset) => preset.id !== state.active);
	const prefixes = others.map(
		(preset) => `https://huggingface.co/${preset.model}/`
	);
	const keys = await cache.keys();
	await Promise.all(
		keys
			.filter((request) =>
				prefixes.some((prefix) => request.url.startsWith(prefix))
			)
			.map((request) => cache.delete(request))
	);
	await Promise.all(others.map((preset) => dropModel(preset.id)));
	await refreshDownloaded();
};

/** Throws away the index of the model in use and builds it again. */
export const rebuildIndex = async (workspace: Workspace): Promise<void> => {
	const id = state.active;
	if (!id || job) {
		return;
	}
	await dropModel(id);
	loadedIndex = null;
	await switchModel(id, workspace);
};

const syncLatest = async (): Promise<void> => {
	queued = false;
	const workspace = latest;
	const search = activeSearcher();
	if (!(workspace && search) || job) {
		return;
	}
	const stop = new AbortController();
	pass = { id: workspace.id, stop };
	try {
		// The model itself loads only when a page is new or changed.
		const pages = await indexWorkspace(workspace, search, {
			signal: stop.signal,
		});
		loadedIndex = {
			key: `${spaceOf(workspace)}\u0000${search.preset.id}`,
			pages,
		};
	} catch {
		// The next save or focus tries again.
	} finally {
		pass = null;
	}
};

/**
 * Keeps the index of the model in use up to date with the open workspace, in
 * the background. One update runs at a time, and one more waits at most; an
 * update of a workspace that is no longer open ends.
 */
export const syncIndex = (workspace: Workspace): Promise<void> => {
	latest = workspace;
	if (pass && pass.id !== workspace.id) {
		pass.stop.abort();
	}
	if (!queued) {
		queued = true;
		syncing = syncing.then(syncLatest);
	}
	return syncing;
};

/** Re-embeds one page after it was saved. */
export const indexPage = (
	workspace: Workspace,
	path: string,
	text: string
): Promise<void> => {
	syncing = syncing.then(async () => {
		const running = activeSearcher();
		if (!running || job) {
			return;
		}
		try {
			const space = spaceOf(workspace);
			const model = running.preset.id;
			const pages = await indexFor(space, model);
			if (pages.get(path)?.hash === textHash(text)) {
				return;
			}
			const page = await embedPage(running, path, text);
			pages.set(path, page);
			await writePages(space, model, new Map([[path, page]]), []);
		} catch {
			// The next full update picks it up.
		}
	});
	return syncing;
};

/** Loads the model in use before the first query, so the first search is quick. */
export const warmSearch = (): void => {
	activeSearcher()
		?.load()
		.catch(() => undefined);
};

/** Pages closest in meaning to `query`, best first. Empty when no model is in use. */
export const searchByMeaning = async (
	workspace: Workspace,
	query: string,
	limit = 5
): Promise<MeaningHit[]> => {
	const running = activeSearcher();
	if (!running) {
		return [];
	}
	const { preset } = running;
	const [vectors, pages] = await Promise.all([
		running.embed([preset.query(query)]),
		indexFor(spaceOf(workspace), preset.id),
	]);
	const [vector] = vectors;
	if (!vector) {
		return [];
	}
	const indexed: IndexedPage[] = [...pages].map(([path, page]) => ({
		chunks: page.chunks,
		path,
	}));
	return rankPages(vector, indexed, limit, preset.minScore);
};
