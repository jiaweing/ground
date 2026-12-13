import { useSyncExternalStore } from "react";
import {
	DESKTOP_CHAT_MODELS,
	type DesktopChatModel,
	defaultDesktopModel,
	desktopChatModelById,
	ggufUrl,
	type Machine,
	quantFor,
	WEB_CHAT_MODELS,
	type WebChatModel,
	webChatModelById,
} from "@/lib/chat-models";
import type { ChatReply, ChatRequest, WorkerMessage } from "@/lib/chat-worker";
import { invoke, isComputerApp } from "@/lib/desktop-folder";
import { fileUrl, MODEL_CACHE } from "@/lib/search-models";

/**
 * The chat model that runs on this device (docs/plan.md, Bring your own AI).
 * In a browser a worker runs it with transformers.js; in the desktop app the
 * Tauri shell (src-tauri/src/llm.rs) downloads llama.cpp and the GGUF file and
 * runs llama-server on this computer. Picking a model downloads it; the first
 * question downloads it too when it is missing.
 */

export interface LocalChatState {
	/** Web: model ids downloaded. Desktop: GGUF file names downloaded. */
	downloaded: ReadonlySet<string>;
	downloading: { id: string; loaded: number; total: number } | null;
	/** Why the model could not download or start. */
	error: string | null;
	/** This computer's memory, in the desktop app once known. */
	machine: Machine | null;
}

const STOPPED = "Stopped";
/** The loaded model leaves memory after this long without a question. */
const IDLE_UNLOAD = 5 * 60_000;
const POLL = 400;

let state: LocalChatState = {
	downloaded: new Set(),
	downloading: null,
	error: null,
	machine: null,
};
const listeners = new Set<() => void>();

const setState = (next: Partial<LocalChatState>) => {
	state = { ...state, ...next };
	for (const listener of listeners) {
		listener();
	}
};

/** Download and machine state, for Settings and the Ask AI panel. */
export const useLocalChat = (): LocalChatState =>
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => state,
		() => state
	);

const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

// Browser ---------------------------------------------------------------

class ChatWorker {
	private readonly worker = new Worker(
		new URL("./chat-worker.ts", import.meta.url),
		{ type: "module" }
	);
	private next = 0;
	private readonly pending = new Map<
		number,
		{
			onPiece?: (text: string) => void;
			onProgress?: (loaded: number, total: number) => void;
			reject: (error: Error) => void;
			resolve: () => void;
		}
	>();

	readonly model: WebChatModel;

	constructor(model: WebChatModel) {
		this.model = model;
		this.worker.onmessage = (event: MessageEvent<ChatReply>) => {
			const reply = event.data;
			const waiting = this.pending.get(reply.id);
			if (!waiting) {
				return;
			}
			if (reply.type === "progress") {
				waiting.onProgress?.(reply.loaded, reply.total);
			} else if (reply.type === "piece") {
				waiting.onPiece?.(reply.text);
			} else {
				this.pending.delete(reply.id);
				if (reply.type === "error") {
					waiting.reject(new Error(reply.message));
				} else {
					waiting.resolve();
				}
			}
		};
		this.worker.onerror = (event) => {
			for (const waiting of this.pending.values()) {
				waiting.reject(new Error(event.message || "The chat model stopped"));
			}
			this.pending.clear();
		};
	}

	private send(
		request: (id: number) => ChatRequest,
		handlers: {
			onPiece?: (text: string) => void;
			onProgress?: (loaded: number, total: number) => void;
		} = {}
	): Promise<void> {
		this.next += 1;
		const id = this.next;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { ...handlers, reject, resolve });
			this.worker.postMessage(request(id));
		});
	}

	load(onProgress: (loaded: number, total: number) => void): Promise<void> {
		return this.send((id) => ({ id, model: this.model, type: "load" }), {
			onProgress,
		});
	}

	generate(
		messages: WorkerMessage[],
		onPiece: (text: string) => void
	): Promise<void> {
		return this.send((id) => ({ id, messages, type: "generate" }), {
			onPiece,
		});
	}

	interrupt() {
		this.worker.postMessage({ type: "stop" } satisfies ChatRequest);
	}

	stop() {
		this.worker.terminate();
		for (const waiting of this.pending.values()) {
			waiting.reject(new Error(STOPPED));
		}
		this.pending.clear();
	}
}

let worker: ChatWorker | null = null;
let ready: Promise<void> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let answering = 0;

const stopWorker = () => {
	worker?.stop();
	worker = null;
	ready = null;
};

/** Frees the model's memory once no question came for a while. */
const unloadLater = () => {
	clearTimeout(idleTimer);
	idleTimer = setTimeout(() => {
		if (answering === 0 && !state.downloading) {
			stopWorker();
		}
	}, IDLE_UNLOAD);
};

const cachedAll = async (
	cache: Cache,
	model: WebChatModel,
	files: readonly string[]
): Promise<boolean> =>
	(
		await Promise.all(files.map((file) => cache.match(fileUrl(model, file))))
	).every(Boolean);

const refreshWeb = async (): Promise<void> => {
	if (typeof caches === "undefined") {
		return;
	}
	const cache = await caches.open(MODEL_CACHE);
	const found = new Set<string>();
	await Promise.all(
		WEB_CHAT_MODELS.map(async (model) => {
			if (
				(await cachedAll(cache, model, model.files)) ||
				(await cachedAll(cache, model, model.filesFull))
			) {
				found.add(model.id);
			}
		})
	);
	setState({ downloaded: found });
};

/** A failed cache check leaves the list as it was. */
const refreshWebQuietly = (): Promise<void> =>
	refreshWeb().catch(() => undefined);

/** Loads `model` in the worker, downloading it first when it is not in the cache. */
const ensureWebModel = (model: WebChatModel): Promise<void> => {
	clearTimeout(idleTimer);
	if (worker?.model.id === model.id && ready) {
		return ready;
	}
	stopWorker();
	const running = new ChatWorker(model);
	worker = running;
	const fresh = !state.downloaded.has(model.id);
	if (fresh) {
		setState({
			downloading: { id: model.id, loaded: 0, total: model.size },
			error: null,
		});
	}
	const loading = running
		.load((loaded, total) => {
			if (worker === running && state.downloading) {
				setState({
					downloading: {
						id: model.id,
						loaded,
						total: Math.max(total, loaded, 1),
					},
				});
			}
		})
		.then(refreshWebQuietly)
		.finally(() => {
			if (worker === running) {
				setState({ downloading: null });
			}
		});
	ready = loading;
	loading.catch((error: unknown) => {
		if (worker === running) {
			stopWorker();
			if (messageOf(error) !== STOPPED) {
				setState({ error: messageOf(error) });
			}
		}
	});
	return loading;
};

const streamWeb = async (
	model: WebChatModel,
	messages: WorkerMessage[],
	onText: (piece: string) => void,
	signal?: AbortSignal
): Promise<void> => {
	answering += 1;
	try {
		await ensureWebModel(model);
		const running = worker;
		if (!running) {
			throw new Error(STOPPED);
		}
		if (signal?.aborted) {
			return;
		}
		const stop = () => running.interrupt();
		signal?.addEventListener("abort", stop, { once: true });
		try {
			await running.generate(messages, onText);
		} finally {
			signal?.removeEventListener("abort", stop);
		}
	} finally {
		answering -= 1;
		unloadLater();
	}
};

// Desktop ---------------------------------------------------------------

/** What llm.rs reports while it downloads. */
interface Progress {
	loaded: number;
	total: number;
}

const refreshDesktop = async (): Promise<void> => {
	const [machine, files] = await Promise.all([
		state.machine
			? Promise.resolve(state.machine)
			: invoke<Machine>("llm_machine"),
		invoke<string[]>("llm_files"),
	]);
	setState({ downloaded: new Set(files), machine });
};

const machineNow = async (): Promise<Machine | null> => {
	if (!state.machine) {
		await refreshDesktop().catch(() => undefined);
	}
	return state.machine;
};

/** Runs `job` (an llm.rs call that may download) and shows its progress meanwhile. */
const withProgress = async <T>(
	id: string,
	file: string,
	job: () => Promise<T>
): Promise<T> => {
	if (state.downloaded.has(file)) {
		return job();
	}
	setState({ downloading: { id, loaded: 0, total: 1 }, error: null });
	const timer = setInterval(() => {
		invoke<Progress | null>("llm_progress").then(
			(progress) => {
				if (progress && state.downloading?.id === id) {
					setState({
						downloading: {
							id,
							loaded: progress.loaded,
							total: Math.max(progress.total, 1),
						},
					});
				}
			},
			() => undefined
		);
	}, POLL);
	try {
		return await job();
	} finally {
		clearInterval(timer);
		if (state.downloading?.id === id) {
			setState({ downloading: null });
		}
		await refreshDesktop().catch(() => undefined);
	}
};

const desktopFile = async (
	model: DesktopChatModel
): Promise<{ file: string; url: string }> => {
	const quant = quantFor(model, await machineNow());
	return { file: quant.file, url: ggufUrl(model, quant) };
};

/**
 * Starts llama-server with `id`, downloading llama.cpp and the model first
 * when missing. Resolves with the server's address and the file it runs.
 */
export const startDesktopChat = async (
	id: string
): Promise<{ baseUrl: string; file: string }> => {
	const model =
		desktopChatModelById(id) ??
		(desktopChatModelById(
			defaultDesktopModel(await machineNow())
		) as DesktopChatModel);
	const { file, url } = await desktopFile(model);
	try {
		const port = await withProgress(model.id, file, () =>
			invoke<number>("llm_start", { file, url })
		);
		return { baseUrl: `http://127.0.0.1:${port}/v1`, file };
	} catch (error) {
		const message = messageOf(error);
		if (message !== STOPPED) {
			setState({ error: message });
		}
		throw new Error(message, { cause: error });
	}
};

// Both ------------------------------------------------------------------

/** Looks for downloaded models: the browser cache, or the desktop app's model folder. */
export const refreshLocalChat = async (): Promise<void> => {
	await (isComputerApp() ? refreshDesktop() : refreshWeb());
};

/** Downloads the model `id` when missing, as when it is picked in Settings. */
export const prepareLocalModel = (id: string): void => {
	setState({ error: null });
	if (isComputerApp()) {
		const model = desktopChatModelById(id);
		if (!model) {
			return;
		}
		desktopFile(model)
			.then(({ file, url }) =>
				withProgress(model.id, file, () =>
					invoke<void>("llm_download", { file, url })
				)
			)
			.catch((error: unknown) => {
				if (messageOf(error) !== STOPPED) {
					setState({ error: messageOf(error) });
				}
			});
		return;
	}
	const model = webChatModelById(id);
	if (!model || state.downloaded.has(model.id)) {
		return;
	}
	ensureWebModel(model).then(unloadLater, () => undefined);
};

/** Stops a download. */
export const cancelLocalDownload = (): void => {
	if (isComputerApp()) {
		invoke<void>("llm_cancel").catch(() => undefined);
		return;
	}
	if (answering === 0) {
		stopWorker();
		setState({ downloading: null });
	}
};

/** The downloads other than the model in use, with their size in bytes. */
export const unusedDownloads = (
	current: string
): { keys: string[]; size: number } => {
	if (isComputerApp()) {
		const model = desktopChatModelById(current);
		const keep = model ? quantFor(model, state.machine).file : "";
		const quants = DESKTOP_CHAT_MODELS.flatMap((item) => item.quants);
		const keys = [...state.downloaded].filter((file) => file !== keep);
		const size = keys.reduce(
			(sum, file) =>
				sum + (quants.find((quant) => quant.file === file)?.size ?? 0),
			0
		);
		return { keys, size };
	}
	const models = WEB_CHAT_MODELS.filter(
		(model) => model.id !== current && state.downloaded.has(model.id)
	);
	return {
		keys: models.map((model) => model.id),
		size: models.reduce((sum, model) => sum + model.size, 0),
	};
};

/** Removes the downloaded chat models other than `current`. */
export const deleteUnusedLocalModels = async (
	current: string
): Promise<void> => {
	if (state.downloading) {
		return;
	}
	const { keys } = unusedDownloads(current);
	if (isComputerApp()) {
		await invoke<void>("llm_delete", { files: keys });
		await refreshDesktop();
		return;
	}
	const prefixes = WEB_CHAT_MODELS.filter((model) =>
		keys.includes(model.id)
	).map((model) => `https://huggingface.co/${model.model}/`);
	const cache = await caches.open(MODEL_CACHE);
	const requests = await cache.keys();
	await Promise.all(
		requests
			.filter((request) =>
				prefixes.some((prefix) => request.url.startsWith(prefix))
			)
			.map((request) => cache.delete(request))
	);
	await refreshWeb();
};

/** Whether the on-device model `id` is downloaded. */
export const localDownloaded = (saved: LocalChatState, id: string): boolean => {
	if (isComputerApp()) {
		const model = desktopChatModelById(id);
		return Boolean(
			model && saved.downloaded.has(quantFor(model, saved.machine).file)
		);
	}
	return saved.downloaded.has(id);
};

/**
 * Streams an answer from the browser model `id`. The desktop app goes through
 * `startDesktopChat` and llama-server's OpenAI-style API instead.
 */
export const streamWebChat = (
	id: string,
	system: string,
	messages: readonly { content: string; role: "assistant" | "user" }[],
	onText: (piece: string) => void,
	signal?: AbortSignal
): Promise<void> => {
	const model = webChatModelById(id) ?? (WEB_CHAT_MODELS[0] as WebChatModel);
	return streamWeb(
		model,
		[{ content: system, role: "system" }, ...messages],
		onText,
		signal
	).catch((error: unknown) => {
		throw new Error(
			messageOf(error) === STOPPED
				? `${model.name} stopped before it answered`
				: messageOf(error)
		);
	});
};
