import { stemOf } from "@ground/core/files/paths";
import {
	type IndexedPage,
	type MeaningHit,
	pageChunks,
	rankPages,
	textHash,
	unit,
} from "@ground/core/text/chunks";
import {
	knownVectors,
	lengthBatches,
	pauseLeft,
	usedFirst,
} from "@ground/core/text/index-plan";
import { useSyncExternalStore } from "react";
import {
	deleteNative,
	embedNative,
	giveUpNative,
	loadNative,
	nativeBuild,
	nativeFiles,
	releaseNative,
} from "@/lib/embed-native";
import type { WorkerReply, WorkerRequest } from "@/lib/embed-worker";
import { readRecent } from "@/lib/recent";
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
 * kept in IndexedDB, and a query ranks pages by their closest passage. In the
 * desktop app on a computer, llama.cpp runs the Default model outside the
 * window instead (embed-native.ts), and the worker only when that fails.
 * A new model fills its own index while search keeps using the old one.
 * The model is in memory only while it reads or answers.
 */

export interface SearchModelState {
	/** The model search uses: with its index built, or the first one while it is. */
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
/** An unused model is let go after this long: in memory it is hundreds of MB. */
const IDLE_UNLOAD = 30_000;
/** Pages are read in rounds of about this many passages, each round saved. */
const ROUND = 16;
/**
 * New and changed pages are read after a pause this long, so the model does
 * not stay in memory while somebody writes. A search does not wait for it.
 */
const PAUSE = { longest: 600_000, quiet: 60_000 };

interface StoredPage {
	/** The model's build that made the vectors (EmbedWorker.build). */
	build?: string;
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

/** What `work` gives, or an error as soon as `signal` is aborted. */
const unlessStopped = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
	new Promise((resolve, reject) => {
		const stop = () => reject(new Error("Stopped"));
		signal.addEventListener("abort", stop, { once: true });
		if (signal.aborted) {
			stop();
		}
		work
			.then(resolve, reject)
			.finally(() => signal.removeEventListener("abort", stop));
	});

/**
 * A model in a worker, or in llama.cpp's server. Both start with the first
 * `load` or `embed`, not before, and end when unused for a while; the next use
 * starts them again.
 */
class EmbedWorker {
	private idle: ReturnType<typeof setTimeout> | undefined;
	/** How many things llama.cpp's server does for this one now. */
	private busy = 0;
	private loading: Promise<unknown> | null = null;
	/** The build that `loading` is for. */
	private loadingBuild: string | undefined;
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
	private readonly stopped = new AbortController();
	private worker: Worker | null = null;

	constructor(preset: SearchPreset, onFail?: (error: unknown) => void) {
		this.preset = preset;
		this.onFail = onFail;
	}

	/**
	 * Which build of the model makes the vectors. It changes once, from
	 * llama.cpp's to the worker's, when llama.cpp does not run on this computer.
	 */
	get build(): string | undefined {
		return nativeBuild(this.preset)?.build ?? this.preset.build;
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
			// The next use starts a new one.
			this.end();
		};
		return worker;
	}

	private send(
		request:
			| Omit<Extract<WorkerRequest, { type: "embed" }>, "id">
			| Omit<Extract<WorkerRequest, { type: "load" }>, "id">,
		progress?: (loaded: number, total: number) => void
	): Promise<Float32Array[]> {
		if (this.stopped.signal.aborted) {
			return Promise.reject(new Error("Stopped"));
		}
		clearTimeout(this.idle);
		this.next += 1;
		const id = this.next;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { progress, reject, resolve });
			this.worker ??= this.start();
			this.worker.postMessage({ ...request, id } as WorkerRequest);
		});
	}

	/** Ends the worker or the server, and the memory it holds. */
	private end() {
		clearTimeout(this.idle);
		releaseNative(this);
		this.worker?.terminate();
		this.worker = null;
		this.loading = null;
	}

	/** Ends the model once nothing has asked for a while. */
	private restSoon() {
		clearTimeout(this.idle);
		if (this.pending.size > 0 || this.busy > 0) {
			return;
		}
		this.idle = setTimeout(() => this.end(), IDLE_UNLOAD);
	}

	/**
	 * Has llama.cpp do `work`, a second time when it fails. Null when it fails
	 * again: then the worker runs the model from here on.
	 */
	private async outside<T>(work: () => Promise<T>): Promise<T | null> {
		const { signal } = this.stopped;
		clearTimeout(this.idle);
		this.busy += 1;
		try {
			return await unlessStopped(
				work().catch((error: unknown) => {
					if (signal.aborted) {
						throw error;
					}
					return work();
				}),
				signal
			);
		} catch (error) {
			if (signal.aborted) {
				throw error;
			}
			giveUpNative(error);
			releaseNative(this);
			// What the other build read has to be read again.
			behind = true;
			catchUpSoon();
			return null;
		} finally {
			this.busy -= 1;
			this.restSoon();
		}
	}

	load(progress?: (loaded: number, total: number) => void): Promise<unknown> {
		const { build } = this;
		if (!this.loading || this.loadingBuild !== build) {
			this.loadingBuild = build;
			this.loading = this.begin(progress);
			this.loading.catch((error: unknown) => this.onFail?.(error));
		}
		return this.loading;
	}

	private async begin(
		progress?: (loaded: number, total: number) => void
	): Promise<unknown> {
		const native = nativeBuild(this.preset);
		if (!native) {
			const { dtype, fileName, model, pooling } = this.preset;
			return this.send(
				{ dtype, fileName, model, pooling, type: "load" },
				progress
			);
		}
		const ready = await this.outside(async () => {
			await loadNative(this, native, progress);
			return true;
		});
		if (!ready) {
			return this.load(progress);
		}
		// It works here, so the copy for the worker can go.
		deleteCached([this.preset]).catch(() => undefined);
		return ready;
	}

	async embed(texts: string[]): Promise<Float32Array[]> {
		await this.load();
		const native = nativeBuild(this.preset);
		if (!native && this.loadingBuild !== this.build) {
			// Another use found out that llama.cpp does not run.
			return this.embed(texts);
		}
		const vectors: readonly ArrayLike<number>[] | null = native
			? await this.outside(() => embedNative(this, native, texts))
			: await this.send({ texts, type: "embed" });
		if (!vectors) {
			return this.embed(texts);
		}
		return vectors.map((vector) => unit(vector, this.preset.dims));
	}

	stop() {
		this.stopped.abort();
		this.end();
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
let loadedIndex: {
	key: string;
	pages: Promise<Map<string, StoredPage>>;
} | null = null;
let job: EmbedWorker | null = null;
let syncing: Promise<void> = Promise.resolve();
let started: Promise<void> | null = null;
let autoTried = false;
/** The workspace open now. */
let latest: Workspace | null = null;
/** Whether the open workspace has to be compared with its index. */
let behind = false;
/** Pages saved since the index was last brought up to date. */
const saved = new Map<string, { path: string; workspace: Workspace }>();
/** Brings the index up to date after a pause; `since` is the first change it waits with. */
let pause: { since: number; timer: ReturnType<typeof setTimeout> } | null =
	null;
/** Ends the update that runs, when it is for another workspace. */
let pass: { id: string; stop: AbortController } | null = null;

/** The model search used last time, with a finished index. */
const savedModel = (): PresetId | null =>
	presetById(localStorage.getItem(ACTIVE_KEY))?.id ?? null;

const activeSearcher = (): EmbedWorker | null => {
	const preset = presetById(state.active);
	if (!preset) {
		return null;
	}
	// While its index is built, the same model answers from what is done.
	if (job?.preset.id === preset.id) {
		return job;
	}
	// A new build, or a model the browser threw away, waits for Wi-Fi.
	if (!state.downloaded.has(preset.id) && savesData()) {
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

const indexKey = (space: string, model: PresetId): string =>
	`${space}\u0000${model}`;

const indexFor = (
	space: string,
	model: PresetId
): Promise<Map<string, StoredPage>> => {
	const key = indexKey(space, model);
	if (loadedIndex?.key === key) {
		return loadedIndex.pages;
	}
	const pages = readAll(space, model);
	loadedIndex = { key, pages };
	pages.catch(() => {
		if (loadedIndex?.pages === pages) {
			loadedIndex = null;
		}
	});
	return pages;
};

/** A page on its way into the index. */
interface PageWork {
	hash: string;
	path: string;
	stamp: string;
	texts: string[];
	title: string;
	/** One per text; the missing ones are for the model. */
	vectors: (Float32Array | undefined)[];
}

/** Finds a page again after it moved: its title and its text. */
const movedKey = (title: string, hash: string): string =>
	`${title}\u0000${hash}`;

/**
 * What the index needs for a page's file as it is now, or null when the record
 * stored is up to date. Passages that did not change keep their vectors, and so
 * does a page that only `moved`.
 */
const readPage = async (
	workspace: Workspace,
	build: string | undefined,
	{ path, stamp }: { path: string; stamp: string },
	stored: StoredPage | undefined,
	moved?: ReadonlyMap<string, StoredPage>
): Promise<PageWork | null> => {
	const current = stored?.build === build ? stored : undefined;
	if (current && stamp !== "" && current.stamp === stamp) {
		return null;
	}
	const text = await readText(workspace.root, path).catch(() => null);
	if (text === null) {
		return null;
	}
	const hash = textHash(text);
	if (stamp === "" && current?.hash === hash) {
		return null;
	}
	const title = stemOf(path);
	const passages = pageChunks(text);
	const texts = passages.length > 0 ? passages : [""];
	const before = current ?? moved?.get(movedKey(title, hash));
	return {
		hash,
		path,
		stamp,
		texts,
		title,
		vectors: knownVectors(
			texts.map((passage) => passage || title),
			before?.chunks
		),
	};
};

/**
 * Fills in the missing vectors of `work`, all by one `build`: it fails when
 * the worker goes over to another one. A `signal` ends it early.
 */
const embedMissing = async (
	worker: EmbedWorker,
	work: readonly PageWork[],
	build: string | undefined,
	signal?: AbortSignal
): Promise<void> => {
	const { batch: most = 1, doc } = worker.preset;
	const missing = work.flatMap((page) =>
		page.texts
			.map((text, place) => ({ input: doc(page.title, text), page, place }))
			.filter(({ place }) => !page.vectors[place])
	);
	const inputs = missing.map(({ input }) => input);
	for (const places of lengthBatches(inputs, most)) {
		signal?.throwIfAborted();
		const batch = places.map((place) => missing[place]);
		// biome-ignore lint/performance/noAwaitInLoops: batches run one after another to bound memory
		const vectors = await worker.embed(batch.map(({ input }) => input));
		if (worker.build !== build) {
			throw new Error("The search model changed while it read");
		}
		batch.forEach(({ page, place }, index) => {
			page.vectors[place] = vectors[index];
		});
	}
};

/** The records of pages whose vectors are all there. */
const recordsOf = (
	work: readonly PageWork[],
	build: string | undefined
): Map<string, StoredPage> =>
	new Map(
		work.map(({ hash, path, stamp, texts, title, vectors }) => [
			path,
			{
				build,
				chunks: texts.flatMap((text, place) => {
					const vector = vectors[place];
					return vector ? [{ text: text || title, vector }] : [];
				}),
				hash,
				stamp,
			},
		])
	);

interface IndexOptions {
	onProgress?: (done: number, total: number) => void;
	signal?: AbortSignal;
}

/** One pass of `indexWorkspace`, with the build the worker has at the start. */
const indexPass = async (
	workspace: Workspace,
	worker: EmbedWorker,
	{ onProgress, signal }: IndexOptions
): Promise<Map<string, StoredPage>> => {
	const space = spaceOf(workspace);
	const { build, preset } = worker;
	const stored = await (state.active === preset.id
		? indexFor(space, preset.id)
		: readAll(space, preset.id));
	const notes = usedFirst(
		await scanNotes(workspace.root, { signal }),
		readRecent(workspace)
	);
	const live = new Set(notes.map(({ path }) => path));
	const removed = [...stored.keys()].filter((path) => !live.has(path));
	const moved = new Map<string, StoredPage>();
	for (const path of removed) {
		const page = stored.get(path);
		if (page && page.build === build) {
			moved.set(movedKey(stemOf(path), page.hash), page);
		}
		stored.delete(path);
	}
	if (removed.length > 0) {
		await writePages(space, preset.id, new Map(), removed);
	}
	let count = 0;
	let passages = 0;
	let work: PageWork[] = [];
	const finishRound = async () => {
		await embedMissing(worker, work, build, signal);
		const records = recordsOf(work, build);
		await writePages(space, preset.id, records, []);
		for (const [path, page] of records) {
			stored.set(path, page);
		}
		count += work.length;
		onProgress?.(count, notes.length);
		passages = 0;
		work = [];
	};
	onProgress?.(count, notes.length);
	for (const note of notes) {
		signal?.throwIfAborted();
		// biome-ignore lint/performance/noAwaitInLoops: one page at a time so progress counts up and memory stays flat
		const page = await readPage(
			workspace,
			build,
			note,
			stored.get(note.path),
			moved
		);
		if (page) {
			work.push(page);
			passages += page.vectors.filter((vector) => !vector).length;
		} else {
			count += 1;
			onProgress?.(count, notes.length);
		}
		if (passages >= ROUND || work.length >= 50) {
			await finishRound();
		}
	}
	if (work.length > 0) {
		await finishRound();
	}
	return stored;
};

/**
 * Brings `model`'s index of the workspace up to date: new and changed pages
 * are embedded, removed pages dropped, the pages used last first. Reports the
 * pages done. A `signal` ends it early, with what was done so far kept. The
 * model in use finds each page as soon as it is done.
 */
const indexWorkspace = async (
	workspace: Workspace,
	worker: EmbedWorker,
	options: IndexOptions
): Promise<Map<string, StoredPage>> => {
	const { build } = worker;
	try {
		return await indexPass(workspace, worker, options);
	} catch (error) {
		if (worker.build === build) {
			throw error;
		}
		// llama.cpp stopped on the way: the worker reads every page itself.
		return indexPass(workspace, worker, options);
	}
};

/** Deletes what the browser cache holds of these models. */
const deleteCached = async (
	presets: readonly SearchPreset[]
): Promise<void> => {
	if (typeof caches === "undefined") {
		return;
	}
	const cache = await caches.open(MODEL_CACHE);
	const prefixes = presets.map(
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
};

/** Looks for downloaded models in the browser cache, and in the desktop app's folder. */
export const refreshDownloaded = async (): Promise<void> => {
	const files = await nativeFiles();
	const cache =
		typeof caches === "undefined" ? null : await caches.open(MODEL_CACHE);
	const found = new Set<PresetId>();
	await Promise.all(
		PRESETS.map(async (preset) => {
			const native = nativeBuild(preset);
			if (native) {
				if (files.has(native.file)) {
					found.add(preset.id);
				}
				return;
			}
			if (!cache) {
				return;
			}
			const hits = await Promise.all(
				preset.files.map((file) => cache.match(fileUrl(preset, file)))
			);
			if (hits.every(Boolean)) {
				found.add(preset.id);
				await Promise.all(
					(preset.replaced ?? []).map((file) =>
						cache.delete(fileUrl(preset, file))
					)
				);
			}
		})
	);
	setState({ downloaded: found });
};

/** Starts search with the model from last time, if there was one. */
export const startSearchModel = (): Promise<void> => {
	setState({ active: savedModel() });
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
 * user's own: a first look at Ground should not cost 331 MB. Runs once per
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

/** Downloads a model into the browser cache, or the desktop app's folder. Cancel with `cancelJob`. */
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
	setState({ active: savedModel(), downloading: null, indexing: null });
};

/**
 * Indexes the workspace with a model, then makes it the one search uses. The
 * first model is in use at once: search finds the pages it has read so far.
 */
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
	// Two models at once would take twice the memory.
	pass?.stop.abort();
	setState({
		active: state.active ?? id,
		error: null,
		indexing: { done: 0, id, total: 0 },
	});
	try {
		// The model itself loads with the first page to read.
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
		const previous = savedModel();
		searcher?.stop();
		searcher = worker;
		job = null;
		loadedIndex = {
			key: indexKey(spaceOf(workspace), id),
			pages: Promise.resolve(pages),
		};
		localStorage.setItem(ACTIVE_KEY, id);
		setState({ active: id, indexing: null });
		if (previous && previous !== id) {
			await dropModel(previous);
		}
	} catch (error) {
		if (job === worker) {
			worker.stop();
			job = null;
			setState({
				active: savedModel(),
				error: {
					id,
					message: error instanceof Error ? error.message : String(error),
				},
				indexing: null,
			});
		}
	} finally {
		// Pages saved and workspaces opened meanwhile.
		if (latest) {
			syncIndex(latest);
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
	const others = PRESETS.filter((preset) => preset.id !== state.active);
	await deleteCached(others);
	await deleteNative(others.flatMap(({ native }) => native ?? []));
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
	const workspace = latest;
	if (job) {
		// The download or index that runs goes first.
		behind = true;
		return;
	}
	const search = activeSearcher();
	if (!(workspace && search)) {
		return;
	}
	const stop = new AbortController();
	pass = { id: workspace.id, stop };
	try {
		// The model itself loads only when a page is new or changed.
		await indexWorkspace(workspace, search, { signal: stop.signal });
		if (!state.downloaded.has(search.preset.id)) {
			// A new build came down with the first page: the old one can go.
			await refreshDownloaded();
		}
	} catch {
		// The next change to the folder tries again.
	} finally {
		pass = null;
	}
};

/** Reads the pages that were saved, as they are on the disk now. */
const syncSaved = async (): Promise<void> => {
	const pages = [...saved.values()];
	saved.clear();
	for (const { path, workspace } of pages) {
		if (job) {
			behind = true;
			return;
		}
		const search = activeSearcher();
		if (!search) {
			return;
		}
		const { build, preset } = search;
		const space = spaceOf(workspace);
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one page at a time to bound memory
			const index = await indexFor(space, preset.id);
			const page = await readPage(
				workspace,
				build,
				{ path, stamp: "" },
				index.get(path)
			);
			if (page) {
				await embedMissing(search, [page], build);
				const records = recordsOf([page], build);
				await writePages(space, preset.id, records, []);
				for (const [name, record] of records) {
					index.set(name, record);
				}
			}
		} catch {
			// The next full update picks it up.
		}
	}
};

/** Starts what waits for a pause now. */
const catchUp = (): void => {
	clearTimeout(pause?.timer);
	pause = null;
	if (behind) {
		behind = false;
		// The full update sees the saved pages as well.
		saved.clear();
		syncing = syncing.then(syncLatest);
	} else if (saved.size > 0) {
		syncing = syncing.then(syncSaved);
	}
};

const catchUpSoon = (): void => {
	const now = Date.now();
	const since = pause?.since ?? now;
	clearTimeout(pause?.timer);
	pause = { since, timer: setTimeout(catchUp, pauseLeft(since, now, PAUSE)) };
};

/**
 * Keeps the index of the model in use up to date with the open workspace, in
 * the background, after a pause in the changes. One update runs at a time; an
 * update of a workspace that is no longer open ends.
 */
export const syncIndex = (workspace: Workspace): void => {
	latest = workspace;
	if (pass && pass.id !== workspace.id) {
		pass.stop.abort();
	}
	behind = true;
	catchUpSoon();
};

/**
 * Reads one page again after it was saved, once there is a pause in the
 * changes. It is read from the disk then, so the saved text is not kept.
 */
export const indexPage = (
	workspace: Workspace,
	path: string,
	_text?: string
): void => {
	saved.set(`${spaceOf(workspace)}\u0000${path}`, { path, workspace });
	catchUpSoon();
};

/**
 * Loads the model in use before the first query, so the first search is quick,
 * and reads the pages that changed.
 */
export const warmSearch = (): void => {
	activeSearcher()
		?.load()
		.catch(() => undefined);
	catchUp();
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
	catchUp();
	const [{ build, vector }, pages] = await Promise.all([
		running
			.embed([preset.query(query)])
			.then(([first]) => ({ build: running.build, vector: first })),
		indexFor(spaceOf(workspace), preset.id),
	]);
	if (!vector) {
		return [];
	}
	// Vectors by llama.cpp are compared only with its own. Pages that the other
	// one read are read again in the background, and found after that.
	const outside = preset.native?.build;
	const indexed: IndexedPage[] = [...pages]
		.filter(([, page]) => (page.build === outside) === (build === outside))
		.map(([path, page]) => ({ chunks: page.chunks, path }));
	return rankPages(vector, indexed, limit, preset.minScore);
};
