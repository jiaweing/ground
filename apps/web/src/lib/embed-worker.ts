/// <reference lib="webworker" />
import {
	AutoModel,
	AutoTokenizer,
	type FeatureExtractionPipeline,
	pipeline,
	type Tensor,
} from "@huggingface/transformers";
import { setUpModelDownloads } from "@/lib/model-hub";
import type { Pooling } from "@/lib/search-models";

/**
 * Runs one search model off the main thread, so typing never waits on it.
 * Messages: `load` downloads (or reads from the cache) and starts a model,
 * `embed` turns texts into unit-length vectors.
 */

export type WorkerRequest =
	| {
			/** "fp32" only to measure the others against it (scripts/perf/search-model.ts). */
			dtype: "fp32" | "q4" | "q8";
			fileName?: string;
			id: number;
			model: string;
			pooling: Pooling;
			/** Other settings for the runtime, to measure them (scripts/perf/search-model.ts). */
			session?: SessionOptions;
			type: "load";
	  }
	| { id: number; texts: string[]; type: "embed" };

export type WorkerReply =
	| { id: number; loaded: number; total: number; type: "progress" }
	| { id: number; type: "done"; vectors?: Float32Array[] }
	| { id: number; message: string; type: "error" };

setUpModelDownloads();

type SessionOptions = NonNullable<
	NonNullable<
		Parameters<typeof AutoModel.from_pretrained>[1]
	>["session_options"]
>;

/** The runtime gives memory back after each run instead of keeping it. */
const LEAN: SessionOptions = {
	enableCpuMemArena: false,
	enableMemPattern: false,
};

type Embed = (texts: string[]) => Promise<Float32Array[]>;

const scope = self as unknown as DedicatedWorkerGlobalScope;
let embed: Embed | null = null;
let queue: Promise<void> = Promise.resolve();

const rows = (tensor: Tensor): Float32Array[] => {
	const [count = 0, width = 0] = tensor.dims;
	const data = tensor.data as Float32Array;
	return Array.from({ length: count }, (_row, index) =>
		data.slice(index * width, (index + 1) * width)
	);
};

const load = async (
	request: Extract<WorkerRequest, { type: "load" }>
): Promise<Embed> => {
	const progress_callback = (info: {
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
			} satisfies WorkerReply);
		}
	};
	const options = {
		device: "wasm",
		dtype: request.dtype,
		model_file_name: request.fileName,
		progress_callback,
		session_options: request.session ?? LEAN,
	} as const;
	if (request.pooling === "sentence_embedding") {
		const [tokenizer, model] = await Promise.all([
			AutoTokenizer.from_pretrained(request.model, { progress_callback }),
			AutoModel.from_pretrained(request.model, options),
		]);
		return async (texts) => {
			const inputs = tokenizer(texts, { padding: true, truncation: true });
			const output = (await model(inputs)) as { sentence_embedding: Tensor };
			return rows(output.sentence_embedding);
		};
	}
	const extractor = (await pipeline(
		"feature-extraction",
		request.model,
		options
	)) as FeatureExtractionPipeline;
	return async (texts) =>
		rows(
			await extractor(texts, {
				normalize: true,
				pooling: request.pooling as "cls" | "last_token" | "mean",
			})
		);
};

const handle = async (request: WorkerRequest): Promise<void> => {
	try {
		if (request.type === "load") {
			embed = await load(request);
			scope.postMessage({ id: request.id, type: "done" } satisfies WorkerReply);
			return;
		}
		if (!embed) {
			throw new Error("No search model is loaded");
		}
		const vectors = await embed(request.texts);
		scope.postMessage(
			{ id: request.id, type: "done", vectors } satisfies WorkerReply,
			vectors.map((vector) => vector.buffer as ArrayBuffer)
		);
	} catch (error) {
		scope.postMessage({
			id: request.id,
			message: error instanceof Error ? error.message : String(error),
			type: "error",
		} satisfies WorkerReply);
	}
};

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
	queue = queue.then(() => handle(event.data));
};
