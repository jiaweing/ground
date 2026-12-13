/// <reference lib="webworker" />
import {
	type AutomaticSpeechRecognitionPipeline,
	pipeline,
} from "@huggingface/transformers";
import { setUpModelDownloads } from "@/lib/model-hub";
import { fileUrl, MODEL_CACHE } from "@/lib/search-models";
import type { VoiceModel } from "@/lib/voice-models";

/**
 * Runs the voice model off the main thread. Messages: `load` downloads (or
 * reads from the cache) and starts a model, `transcribe` turns 16 kHz mono
 * audio into text.
 */

export type VoiceRequest =
	| { id: number; model: VoiceModel; type: "load" }
	| { audio: Float32Array; id: number; type: "transcribe" };

export type VoiceReply =
	| { id: number; loaded: number; total: number; type: "progress" }
	| { id: number; text?: string; type: "done" }
	| { id: number; message: string; type: "error" };

setUpModelDownloads();

const SAMPLE_RATE = 16_000;
/** Moonshine reads short clips best: longer recordings go in pieces this long. */
const PIECE = SAMPLE_RATE * 30;

const scope = self as unknown as DedicatedWorkerGlobalScope;
type Transcribe = (audio: Float32Array) => Promise<string>;
let transcribe: Transcribe | null = null;
let queue: Promise<void> = Promise.resolve();

const report = (id: number, loaded: number, total: number) =>
	scope.postMessage({
		id,
		loaded,
		total,
		type: "progress",
	} satisfies VoiceReply);

/** A model file from the browser cache, downloading it first when missing. */
const cachedFile = async (
	url: string,
	onBytes: (count: number) => void
): Promise<Blob> => {
	const cache = await caches.open(MODEL_CACHE);
	const hit = await cache.match(url);
	if (hit) {
		const blob = await hit.blob();
		onBytes(blob.size);
		return blob;
	}
	const response = await fetch(url, { referrerPolicy: "no-referrer" });
	if (!(response.ok && response.body)) {
		throw new Error(`The voice model could not download (${response.status})`);
	}
	const reader = response.body.getReader();
	const parts: Uint8Array<ArrayBuffer>[] = [];
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: a download is read in order
		const { done, value } = await reader.read();
		if (done) {
			break;
		}
		parts.push(value);
		onBytes(value.byteLength);
	}
	const blob = new Blob(parts);
	await cache.put(url, new Response(blob));
	return blob;
};

/** Parakeet through parakeet.js: the graphics card when it works, else WebAssembly. */
const loadParakeet = async (
	request: Extract<VoiceRequest, { type: "load" }>
): Promise<Transcribe> => {
	const { model } = request;
	let loaded = 0;
	const blobs = await Promise.all(
		model.files.map((file) =>
			cachedFile(fileUrl(model, file), (count) => {
				loaded += count;
				report(request.id, loaded, model.size);
			})
		)
	);
	const urls = blobs.map((blob) => URL.createObjectURL(blob));
	const [encoderUrl = "", decoderUrl = "", tokenizerUrl = ""] = urls;
	const { fromUrls } = await import("parakeet.js");
	const open = (backend: "wasm" | "webgpu-hybrid") =>
		fromUrls({
			backend,
			decoderUrl,
			encoderUrl,
			preprocessorBackend: "js",
			tokenizerUrl,
		});
	try {
		const parakeet = await open(
			"gpu" in navigator ? "webgpu-hybrid" : "wasm"
		).catch(() => open("wasm"));
		return async (audio) =>
			(await parakeet.transcribeLongAudio(audio, SAMPLE_RATE)).text;
	} finally {
		for (const url of urls) {
			URL.revokeObjectURL(url);
		}
	}
};

/** Whisper and Moonshine through transformers.js on WebAssembly. */
const loadTransformers = async (
	request: Extract<VoiceRequest, { type: "load" }>
): Promise<Transcribe> => {
	const asr = (await pipeline(
		"automatic-speech-recognition",
		request.model.model,
		{
			device: "wasm",
			dtype: "q8",
			progress_callback: (info: {
				loaded?: number;
				status: string;
				total?: number;
			}) => {
				if (info.status === "progress_total") {
					report(request.id, info.loaded ?? 0, info.total ?? 0);
				}
			},
		}
	)) as AutomaticSpeechRecognitionPipeline;
	if (request.model.id.startsWith("moonshine")) {
		return async (audio) => {
			const texts: string[] = [];
			for (let start = 0; start < audio.length; start += PIECE) {
				// biome-ignore lint/performance/noAwaitInLoops: pieces are written down in order
				const output = await asr(audio.subarray(start, start + PIECE));
				const parts = Array.isArray(output) ? output : [output];
				texts.push(...parts.map((part) => part.text));
			}
			return texts.join(" ");
		};
	}
	return async (audio) => {
		// Whisper reads 30 seconds at a time: longer recordings go in overlapping pieces.
		const output = await asr(audio, {
			chunk_length_s: 30,
			stride_length_s: 5,
		});
		const parts = Array.isArray(output) ? output : [output];
		return parts.map((part) => part.text).join(" ");
	};
};

const handle = async (request: VoiceRequest): Promise<void> => {
	try {
		if (request.type === "load") {
			transcribe =
				request.model.engine === "parakeet"
					? await loadParakeet(request)
					: await loadTransformers(request);
			scope.postMessage({ id: request.id, type: "done" } satisfies VoiceReply);
			return;
		}
		if (!transcribe) {
			throw new Error("The voice model is not loaded");
		}
		const text = await transcribe(request.audio);
		scope.postMessage({
			id: request.id,
			text,
			type: "done",
		} satisfies VoiceReply);
	} catch (error) {
		scope.postMessage({
			id: request.id,
			message: error instanceof Error ? error.message : String(error),
			type: "error",
		} satisfies VoiceReply);
	}
};

scope.onmessage = (event: MessageEvent<VoiceRequest>) => {
	queue = queue.then(() => handle(event.data));
};
