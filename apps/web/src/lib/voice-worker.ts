/// <reference lib="webworker" />
import {
	type AutomaticSpeechRecognitionPipeline,
	pipeline,
} from "@huggingface/transformers";
import { setUpModelDownloads } from "@/lib/model-hub";

/**
 * Runs the voice model off the main thread. Messages: `load` downloads (or
 * reads from the cache) and starts the model, `transcribe` turns 16 kHz mono
 * audio into text.
 */

export type VoiceRequest =
	| { id: number; model: string; type: "load" }
	| { audio: Float32Array; id: number; type: "transcribe" };

export type VoiceReply =
	| { id: number; loaded: number; total: number; type: "progress" }
	| { id: number; text?: string; type: "done" }
	| { id: number; message: string; type: "error" };

setUpModelDownloads();

const scope = self as unknown as DedicatedWorkerGlobalScope;
let transcriber: AutomaticSpeechRecognitionPipeline | null = null;
let queue: Promise<void> = Promise.resolve();

const load = async (request: Extract<VoiceRequest, { type: "load" }>) => {
	transcriber = (await pipeline("automatic-speech-recognition", request.model, {
		device: "wasm",
		dtype: "q8",
		progress_callback: (info: {
			loaded?: number;
			status: string;
			total?: number;
		}) => {
			if (info.status === "progress_total") {
				scope.postMessage({
					id: request.id,
					loaded: info.loaded ?? 0,
					total: info.total ?? 0,
					type: "progress",
				} satisfies VoiceReply);
			}
		},
	})) as AutomaticSpeechRecognitionPipeline;
};

const transcribe = async (audio: Float32Array): Promise<string> => {
	if (!transcriber) {
		throw new Error("The voice model is not loaded");
	}
	// Recordings longer than 30 seconds go in overlapping 30 second pieces.
	const output = await transcriber(audio, {
		chunk_length_s: 30,
		stride_length_s: 5,
	});
	const parts = Array.isArray(output) ? output : [output];
	return parts.map((part) => part.text).join(" ");
};

const handle = async (request: VoiceRequest): Promise<void> => {
	try {
		if (request.type === "load") {
			await load(request);
			scope.postMessage({ id: request.id, type: "done" } satisfies VoiceReply);
			return;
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
