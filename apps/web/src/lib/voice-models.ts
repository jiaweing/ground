/**
 * The voice models dictation can use (docs/plan.md, Dictation). Parakeet runs
 * through parakeet.js, on the graphics card where the browser allows it; the
 * others through transformers.js on WebAssembly. All download once from
 * Hugging Face into the browser cache.
 */

export type VoiceModelId =
	| "moonshine-base"
	| "parakeet-v3"
	| "whisper-base"
	| "whisper-small";

export interface VoiceModel {
	/** Shown under the name: size and languages. */
	detail: string;
	engine: "parakeet" | "transformers";
	/** Files that make the model, relative to the repo; all cached means downloaded. */
	files: readonly string[];
	id: VoiceModelId;
	/** Hugging Face model id. */
	model: string;
	name: string;
	/** Download size in bytes. */
	size: number;
}

const MB = 1_000_000;

export const VOICE_MODELS: readonly VoiceModel[] = [
	{
		detail: "409 MB, 25 European languages, the most accurate",
		engine: "parakeet",
		files: [
			"encoder-model.int4.onnx",
			"decoder_joint-model.int8.onnx",
			"vocab.txt",
		],
		id: "parakeet-v3",
		model: "efederici/parakeet-tdt-0.6b-v3-onnx-int4",
		name: "Parakeet v3",
		size: 409 * MB,
	},
	{
		detail: "250 MB, many languages",
		engine: "transformers",
		files: [
			"onnx/encoder_model_quantized.onnx",
			"onnx/decoder_model_merged_quantized.onnx",
		],
		id: "whisper-small",
		model: "onnx-community/whisper-small",
		name: "Whisper small",
		size: 250 * MB,
	},
	{
		detail: "80 MB, many languages",
		engine: "transformers",
		files: [
			"onnx/encoder_model_quantized.onnx",
			"onnx/decoder_model_merged_quantized.onnx",
		],
		id: "whisper-base",
		model: "onnx-community/whisper-base",
		name: "Whisper base",
		size: 80 * MB,
	},
	{
		detail: "63 MB, English only, the fastest",
		engine: "transformers",
		files: [
			"onnx/encoder_model_quantized.onnx",
			"onnx/decoder_model_merged_quantized.onnx",
		],
		id: "moonshine-base",
		model: "onnx-community/moonshine-base-ONNX",
		name: "Moonshine base",
		size: 63 * MB,
	},
];

export const DEFAULT_VOICE_MODEL: VoiceModelId = "parakeet-v3";

export const voiceModelById = (id: string | null): VoiceModel | null =>
	VOICE_MODELS.find((model) => model.id === id) ?? null;
