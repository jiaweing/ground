/**
 * The search models (docs/plan.md, Embedding presets): ONNX builds of the same
 * four models, run by transformers.js on WebAssembly. The desktop app on a
 * computer runs the ones with a `native` build outside its window.
 */

export type PresetId = "best" | "default" | "fastest" | "long";

/** How a model turns token vectors into one vector per text. */
export type Pooling = "cls" | "last_token" | "mean" | "sentence_embedding";

/** The same model as a file for llama.cpp (lib/embed-native.ts, src-tauri/src/llm.rs). */
export interface NativeBuild {
	/** Like SearchPreset.build, and never the same: the two never share an index. */
	build: string;
	file: string;
	/** Of one revision, so the file never changes under the same `build`. */
	url: string;
	/** How many numbers the model itself gives, before `dims`. */
	width: number;
}

export interface SearchPreset {
	/** Passages read at once. Left out: one, for models not measured with more. */
	batch?: number;
	/**
	 * Which build of the model made a vector. A new build goes under a new name,
	 * so pages read by the one before are read again in the background.
	 */
	build?: string;
	/** Shown under the name: model, size and one note. */
	detail: string;
	/** Keep this many dimensions (Matryoshka models), then rescale to unit length. */
	dims?: number;
	/** Text as the model wants a page passage. */
	doc: (title: string, text: string) => string;
	dtype: "q4" | "q8";
	/** The ONNX file name before the dtype suffix, when not "model". */
	fileName?: string;
	/** Files that make the model, relative to the model repo; all cached means downloaded. */
	files: readonly string[];
	id: PresetId;
	/** Scores under this are not shown as matches. */
	minScore: number;
	/** Hugging Face model id. */
	model: string;
	name: string;
	/** Left out: the desktop app runs the model in its window, as a browser does. */
	native?: NativeBuild;
	pooling: Pooling;
	/** Text as the model wants a search query. */
	query: (text: string) => string;
	/** Files of a build used before, deleted once `files` are all here. */
	replaced?: readonly string[];
	/** Download size in bytes: the model files plus the tokenizer and config. */
	size: number;
}

const MB = 1_000_000;

const titled = (title: string, text: string): string =>
	text ? `${title}\n${text}` : title;

export const PRESETS: readonly SearchPreset[] = [
	{
		build: "q8",
		detail: "EmbeddingGemma 300M, 331 MB, multilingual",
		dims: 256,
		doc: (title, text) => `title: ${title || "none"} | text: ${text || title}`,
		// Not the smaller 4-bit builds: WebAssembly cannot open "model_q4", and
		// "model_no_gather_q4" reads a third as fast (scripts/perf/search-model.ts).
		dtype: "q8",
		files: ["onnx/model_quantized.onnx", "onnx/model_quantized.onnx_data"],
		id: "default",
		minScore: 0.3,
		model: "onnx-community/embeddinggemma-300m-ONNX",
		name: "Default",
		// The same 8 bits, so search finds the same. This file has the model's last
		// two layers in it: without them its numbers cannot be cut to `dims`.
		native: {
			build: "llama-q8",
			file: "embeddinggemma-300M-Q8_0.gguf",
			url: "https://huggingface.co/ggml-org/embeddinggemma-300M-GGUF/resolve/0f741b5a6585bd53aeb15cd1372c56f2a0f65e12/embeddinggemma-300M-Q8_0.gguf",
			width: 768,
		},
		pooling: "sentence_embedding",
		query: (text) => `task: search result | query: ${text}`,
		replaced: [
			"onnx/model_no_gather_q4.onnx",
			"onnx/model_no_gather_q4.onnx_data",
		],
		size: 331 * MB,
	},
	{
		detail: "nomic-embed-text v1.5, 138 MB, long context",
		doc: (title, text) => `search_document: ${titled(title, text)}`,
		dtype: "q8",
		files: ["onnx/model_quantized.onnx"],
		id: "long",
		minScore: 0.45,
		model: "nomic-ai/nomic-embed-text-v1.5",
		name: "Long notes",
		pooling: "mean",
		query: (text) => `search_query: ${text}`,
		size: 138 * MB,
	},
	{
		detail: "bge-small-en v1.5, 35 MB, English only",
		doc: titled,
		dtype: "q8",
		files: ["onnx/model_quantized.onnx"],
		id: "fastest",
		minScore: 0.55,
		model: "Xenova/bge-small-en-v1.5",
		name: "Fastest",
		pooling: "cls",
		query: (text) =>
			`Represent this sentence for searching relevant passages: ${text}`,
		size: 35 * MB,
	},
	{
		detail: "Qwen3-Embedding 0.6B, 625 MB, slow on older computers",
		doc: titled,
		dtype: "q8",
		files: ["onnx/model_quantized.onnx"],
		id: "best",
		minScore: 0.35,
		model: "onnx-community/Qwen3-Embedding-0.6B-ONNX",
		name: "Best quality",
		pooling: "last_token",
		query: (text) =>
			`Instruct: Given a search query, retrieve passages from notes that answer it\nQuery:${text}`,
		size: 625 * MB,
	},
];

export const presetById = (id: string | null): SearchPreset | null =>
	PRESETS.find((preset) => preset.id === id) ?? null;

/** Where transformers.js keeps downloaded files (the browser Cache API). */
export const MODEL_CACHE = "transformers-cache";

/** The cache key of a model file: its download URL. */
export const fileUrl = (source: { model: string }, file: string): string =>
	`https://huggingface.co/${source.model}/resolve/main/${file}`;
