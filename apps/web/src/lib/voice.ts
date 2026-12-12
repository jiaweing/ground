import { stemOf } from "@ground/core/files/paths";
import type {
	DictationHandle,
	DictationMark,
} from "@ground/editor/lib/dictation";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { fileUrl, MODEL_CACHE } from "@/lib/search-models";
import type { VoiceReply, VoiceRequest } from "@/lib/voice-worker";
import { readText, type Workspace, writeText } from "@/lib/workspace";

/**
 * Dictation (docs/design/app-ui.md, Dictation): recording starts at once; the
 * voice model downloads the first time, alongside the recording, and each
 * recording is written down once the model is ready. The words go where the
 * caret was when recording started.
 */

const MB = 1_000_000;

/** The voice model: Whisper base, quantized, run by transformers.js on WebAssembly. */
export const VOICE_MODEL = {
	detail: "80 MB, many languages",
	files: [
		"onnx/encoder_model_quantized.onnx",
		"onnx/decoder_model_merged_quantized.onnx",
	],
	model: "onnx-community/whisper-base",
	name: "Whisper base",
	size: 80 * MB,
} as const;

const SAMPLE_RATE = 16_000;
/** Shorter recordings are a tap, not speech. */
const MIN_SAMPLES = SAMPLE_RATE * 0.3;
/** The loaded model leaves memory after this long without dictation. */
const IDLE_UNLOAD = 5 * 60_000;
const STOPPED = "Stopped";
/** What Whisper writes for silence and sounds that are not words. */
const NOISE =
	/\[[^\]]*\]|\([^)]*(?:silence|music|inaudible|applause|laughter|noise)[^)]*\)/gi;
const SPACES = /\s+/g;

export interface VoiceState {
	downloaded: boolean;
	downloading: { loaded: number; total: number } | null;
	/** Why the model could not load or write down a recording. */
	error: string | null;
	/** When the recording started; null while not recording. */
	recordingSince: number | null;
	/** Recordings not yet written down. */
	waiting: number;
	/** True while the model turns a recording into text. */
	writing: boolean;
}

/** The page editor that is open, registered by PageView. */
export interface DictationTarget {
	handle: DictationHandle;
	/** The page's path now; it changes when the page is renamed. */
	path: () => string | null;
	workspace: Workspace;
}

interface Job {
	audio: Float32Array;
	handle: DictationHandle;
	mark: DictationMark | null;
	path: string;
	workspace: Workspace;
}

let state: VoiceState = {
	downloaded: false,
	downloading: null,
	error: null,
	recordingSince: null,
	waiting: 0,
	writing: false,
};
const listeners = new Set<() => void>();

const setState = (next: Partial<VoiceState>) => {
	state = { ...state, ...next };
	for (const listener of listeners) {
		listener();
	}
};

/** Dictation and voice model state, for the dictation bar and Settings. */
export const useVoice = (): VoiceState =>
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

class VoiceWorker {
	private readonly worker = new Worker(
		new URL("./voice-worker.ts", import.meta.url),
		{ type: "module" }
	);
	private next = 0;
	private readonly pending = new Map<
		number,
		{
			progress?: (loaded: number, total: number) => void;
			reject: (error: Error) => void;
			resolve: (text: string) => void;
		}
	>();

	constructor() {
		this.worker.onmessage = (event: MessageEvent<VoiceReply>) => {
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
			if (reply.type === "error") {
				waiting.reject(new Error(reply.message));
			} else {
				waiting.resolve(reply.text ?? "");
			}
		};
		this.worker.onerror = (event) => {
			for (const waiting of this.pending.values()) {
				waiting.reject(new Error(event.message || "The voice model stopped"));
			}
			this.pending.clear();
		};
	}

	private send(
		request: (id: number) => VoiceRequest,
		progress?: (loaded: number, total: number) => void
	): Promise<string> {
		this.next += 1;
		const id = this.next;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { progress, reject, resolve });
			this.worker.postMessage(request(id));
		});
	}

	load(progress: (loaded: number, total: number) => void): Promise<string> {
		return this.send(
			(id) => ({ id, model: VOICE_MODEL.model, type: "load" }),
			progress
		);
	}

	transcribe(audio: Float32Array): Promise<string> {
		return this.send((id) => ({ audio, id, type: "transcribe" }));
	}

	stop() {
		this.worker.terminate();
		for (const waiting of this.pending.values()) {
			waiting.reject(new Error(STOPPED));
		}
		this.pending.clear();
	}
}

let worker: VoiceWorker | null = null;
let ready: Promise<void> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let target: DictationTarget | null = null;
interface Session {
	/** False once cancelled: the recording is thrown away. */
	keep: boolean;
	recorder: MediaRecorder;
}

let session: Session | null = null;
let starting = false;
let processing = false;
const jobs: Job[] = [];

/** PageView registers its editor; the returned function lets go of it. */
export const registerDictationTarget = (
	next: DictationTarget
): (() => void) => {
	target = next;
	return () => {
		if (target === next) {
			target = null;
		}
	};
};

/** Looks for the voice model in the browser cache. */
export const refreshVoiceModel = async (): Promise<void> => {
	if (typeof caches === "undefined") {
		return;
	}
	const cache = await caches.open(MODEL_CACHE);
	const hits = await Promise.all(
		VOICE_MODEL.files.map((file) => cache.match(fileUrl(VOICE_MODEL, file)))
	);
	setState({ downloaded: hits.every(Boolean) });
};

const refreshQuietly = async (): Promise<void> => {
	try {
		await refreshVoiceModel();
	} catch {
		// The Settings row keeps its last state.
	}
};

const stopWorker = () => {
	worker?.stop();
	worker = null;
	ready = null;
};

/** Frees the model's memory once dictation has been idle for a while. */
const unloadLater = () => {
	clearTimeout(idleTimer);
	idleTimer = setTimeout(() => {
		if (!(session || jobs.length > 0 || state.downloading)) {
			stopWorker();
		}
	}, IDLE_UNLOAD);
};

/** Loads the voice model, downloading it first when it is not in the cache. */
const ensureModel = (): Promise<void> => {
	clearTimeout(idleTimer);
	if (ready) {
		return ready;
	}
	const running = new VoiceWorker();
	worker = running;
	if (!state.downloaded) {
		setState({
			downloading: { loaded: 0, total: VOICE_MODEL.size },
			error: null,
		});
	}
	const loading = running
		.load((loaded, total) => {
			if (worker === running && state.downloading) {
				setState({
					downloading: { loaded, total: Math.max(total, VOICE_MODEL.size) },
				});
			}
		})
		.then(refreshQuietly)
		.finally(() => {
			if (worker === running) {
				setState({ downloading: null });
			}
		});
	ready = loading;
	loading.catch(() => {
		if (worker === running) {
			stopWorker();
		}
	});
	return loading;
};

/** Downloads the voice model ahead of the first dictation. */
export const downloadVoiceModel = (): void => {
	ensureModel().then(unloadLater, (error: unknown) => {
		if (messageOf(error) !== STOPPED) {
			setState({ error: messageOf(error) });
		}
	});
};

/** Stops a download started from Settings; not while a recording waits for it. */
export const cancelVoiceDownload = (): void => {
	if (session || jobs.length > 0) {
		return;
	}
	stopWorker();
	setState({ downloading: null });
};

/** Removes the voice model from this browser; it downloads again on the next dictation. */
export const deleteVoiceModel = async (): Promise<void> => {
	if (session || jobs.length > 0 || state.downloading) {
		return;
	}
	stopWorker();
	const cache = await caches.open(MODEL_CACHE);
	const prefix = `https://huggingface.co/${VOICE_MODEL.model}/`;
	const keys = await cache.keys();
	await Promise.all(
		keys
			.filter((request) => request.url.startsWith(prefix))
			.map((request) => cache.delete(request))
	);
	await refreshVoiceModel();
};

/** Whisper's notes for silence and sounds, and extra spaces, taken out. */
export const cleanTranscript = (text: string): string =>
	text.replace(NOISE, " ").replace(SPACES, " ").trim();

/** A recording as 16 kHz mono samples, the way Whisper reads audio. */
const toSamples = async (blob: Blob): Promise<Float32Array> => {
	const context = new AudioContext({ sampleRate: SAMPLE_RATE });
	try {
		const buffer = await context.decodeAudioData(await blob.arrayBuffer());
		const channels = buffer.numberOfChannels;
		if (channels === 1) {
			return buffer.getChannelData(0);
		}
		const mono = new Float32Array(buffer.length);
		for (let channel = 0; channel < channels; channel += 1) {
			const data = buffer.getChannelData(channel);
			for (let index = 0; index < data.length; index += 1) {
				mono[index] = (mono[index] ?? 0) + (data[index] ?? 0) / channels;
			}
		}
		return mono;
	} finally {
		context.close().catch(() => undefined);
	}
};

/** Puts the words where the caret was, or at the end of the page, or in its file. */
const deliver = async (job: Job, text: string) => {
	if (!text) {
		toast("Nothing was heard");
		return;
	}
	const open = target;
	const openPath = open?.path() ?? null;
	if (
		open?.handle === job.handle &&
		openPath !== null &&
		open.handle.insert(text, job.mark)
	) {
		return;
	}
	if (
		open &&
		open.workspace === job.workspace &&
		openPath === job.path &&
		open.handle.insert(text)
	) {
		return;
	}
	try {
		const before = (await readText(job.workspace.root, job.path)).trimEnd();
		await writeText(
			job.workspace.root,
			job.path,
			`${before}${before ? "\n\n" : ""}${text}\n`
		);
		toast(`Added to ${stemOf(job.path)}`);
	} catch {
		toast.error("The words could not be added to the page.", {
			action: {
				label: "Copy",
				onClick: () => {
					navigator.clipboard.writeText(text).catch(() => undefined);
				},
			},
			duration: Number.POSITIVE_INFINITY,
		});
	}
};

/** Writes down waiting recordings one at a time, once the model is ready. */
const writeDown = async (): Promise<void> => {
	if (processing) {
		return;
	}
	processing = true;
	try {
		let [job] = jobs;
		while (job) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: recordings are written down in order, one at a time
				await ensureModel();
				const running = worker;
				if (!running) {
					return;
				}
				setState({ error: null, writing: true });
				const text = cleanTranscript(await running.transcribe(job.audio));
				jobs.shift();
				setState({ waiting: Math.max(0, state.waiting - 1), writing: false });
				await deliver(job, text);
			} catch (error) {
				// The recording stays; the bar offers Try again.
				setState({ error: messageOf(error), writing: false });
				return;
			}
			[job] = jobs;
		}
	} finally {
		processing = false;
		if (jobs.length === 0) {
			unloadLater();
		}
	}
};

const queueRecording = async (
	blob: Blob,
	where: Omit<Job, "audio">
): Promise<void> => {
	let audio: Float32Array;
	try {
		audio = await toSamples(blob);
	} catch {
		setState({ waiting: Math.max(0, state.waiting - 1) });
		toast.error("The recording could not be read.");
		return;
	}
	if (audio.length < MIN_SAMPLES) {
		setState({ waiting: Math.max(0, state.waiting - 1) });
		toast("Nothing was heard");
		return;
	}
	jobs.push({ audio, ...where });
	await writeDown();
};

const microphoneProblem = (error: unknown): string => {
	const name = error instanceof DOMException ? error.name : "";
	if (name === "NotAllowedError" || name === "SecurityError") {
		return "Ground needs the microphone to dictate. Allow it in the browser's site settings.";
	}
	if (name === "NotFoundError") {
		return "No microphone was found.";
	}
	return "The microphone could not start.";
};

/** True when this browser can record audio. */
export const canDictate = (): boolean =>
	typeof window !== "undefined" &&
	typeof MediaRecorder !== "undefined" &&
	Boolean(navigator.mediaDevices?.getUserMedia);

/**
 * Starts recording into the open page. The voice model downloads alongside
 * when it is missing, so recording never waits for it.
 */
export const startDictation = async (): Promise<void> => {
	const at = target;
	const path = at?.path();
	if (session || starting || !at || !path) {
		return;
	}
	if (!canDictate()) {
		toast.error("This browser cannot record audio.");
		return;
	}
	starting = true;
	let stream: MediaStream;
	try {
		stream = await navigator.mediaDevices.getUserMedia({
			audio: {
				channelCount: 1,
				echoCancellation: true,
				noiseSuppression: true,
			},
		});
	} catch (error) {
		toast.error(microphoneProblem(error));
		return;
	} finally {
		starting = false;
	}
	const mark = at.handle.mark();
	const recorder = new MediaRecorder(stream);
	const current: Session = { keep: true, recorder };
	const chunks: Blob[] = [];
	recorder.ondataavailable = (event) => {
		if (event.data.size > 0) {
			chunks.push(event.data);
		}
	};
	recorder.onstop = () => {
		for (const track of stream.getTracks()) {
			track.stop();
		}
		if (!current.keep) {
			mark?.ref.unref();
			return;
		}
		queueRecording(new Blob(chunks, { type: recorder.mimeType }), {
			handle: at.handle,
			mark,
			path,
			workspace: at.workspace,
		}).catch(() => undefined);
	};
	session = current;
	recorder.start(1000);
	setState({ error: null, recordingSince: Date.now() });
	ensureModel().catch(() => undefined);
};

/** Stops recording; the recording is written down once the model is ready. */
export const stopDictation = (): void => {
	const current = session;
	if (!current) {
		return;
	}
	session = null;
	current.recorder.stop();
	setState({ recordingSince: null, waiting: state.waiting + 1 });
};

/** Stops recording and throws the recording away. */
export const cancelDictation = (): void => {
	const current = session;
	if (!current) {
		return;
	}
	session = null;
	current.keep = false;
	current.recorder.stop();
	setState({ recordingSince: null });
	if (jobs.length === 0) {
		unloadLater();
	}
};

/** Tries the waiting recordings again after the model failed. */
export const retryDictation = (): void => {
	setState({ error: null });
	writeDown().catch(() => undefined);
};

/** Throws away recordings that wait for a model that could not load. */
export const discardDictation = (): void => {
	for (const job of jobs.splice(0)) {
		job.mark?.ref.unref();
	}
	setState({ error: null, waiting: 0, writing: false });
	unloadLater();
};
