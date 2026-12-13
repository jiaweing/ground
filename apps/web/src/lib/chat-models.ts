/**
 * The chat models Ground runs itself, with no account or key (docs/plan.md,
 * Bring your own AI). In a browser: the small models from the transformers.js
 * WebGPU demos. In the desktop app: Gemma 4 through llama.cpp, at the
 * quantization this computer's memory fits.
 */

const MB = 1_000_000;

/** A model transformers.js runs in the browser. */
export interface WebChatModel {
	/** Shown under the name. */
	detail: string;
	/** Files for the graphics card (4-bit weights, 16-bit maths); all cached means downloaded. */
	files: readonly string[];
	/** Files for browsers without 16-bit maths on the graphics card, or without one. */
	filesFull: readonly string[];
	id: string;
	/** Hugging Face model id. */
	model: string;
	name: string;
	/** Download size in bytes of `files`. */
	size: number;
	/** Download size in bytes of `filesFull`. */
	sizeFull: number;
}

export const WEB_CHAT_MODELS: readonly WebChatModel[] = [
	{
		detail: "1.1 GB, the best answers",
		files: ["onnx/model_q4f16.onnx"],
		filesFull: ["onnx/model_q4.onnx"],
		id: "smollm2-1.7b",
		model: "HuggingFaceTB/SmolLM2-1.7B-Instruct",
		name: "SmolLM2 1.7B",
		size: 1109 * MB,
		sizeFull: 1412 * MB,
	},
	{
		detail: "1.1 GB",
		files: ["onnx/model_q4f16.onnx", "onnx/model_q4f16.onnx_data"],
		filesFull: ["onnx/model_q4.onnx", "onnx/model_q4.onnx_data"],
		id: "llama-3.2-1b",
		model: "onnx-community/Llama-3.2-1B-Instruct-ONNX",
		name: "Llama 3.2 1B",
		size: 1090 * MB,
		sizeFull: 1693 * MB,
	},
	{
		detail: "570 MB, the fastest, loose answers",
		files: ["onnx/model_q4f16.onnx"],
		filesFull: ["onnx/model_q4.onnx"],
		id: "qwen3-0.6b",
		model: "onnx-community/Qwen3-0.6B-ONNX",
		name: "Qwen3 0.6B",
		size: 570 * MB,
		sizeFull: 919 * MB,
	},
];

export const DEFAULT_WEB_CHAT_MODEL = "smollm2-1.7b";

export const webChatModelById = (id: string | null): WebChatModel | null =>
	WEB_CHAT_MODELS.find((model) => model.id === id) ?? null;

/** One quantization of a desktop model: fewer bits is smaller and a bit less exact. */
export interface Quant {
	file: string;
	/** "Q4_K_M" and the like, as llama.cpp names it. */
	name: string;
	/** File size in bytes. */
	size: number;
}

/** A model the desktop app runs through llama.cpp. */
export interface DesktopChatModel {
	/** Shown under the name, before the size. */
	detail: string;
	id: string;
	/** Hugging Face repo with the GGUF files. */
	model: string;
	name: string;
	/** Memory for the context and working space on top of the file, in bytes. */
	overhead: number;
	/** Best first. */
	quants: readonly Quant[];
}

const gguf = (
	stem: string,
	sizes: readonly [string, number][]
): readonly Quant[] =>
	sizes.map(([name, size]) => ({
		file: `${stem}-${name}.gguf`,
		name: name.replace("UD-", ""),
		size: size * MB,
	}));

export const DESKTOP_CHAT_MODELS: readonly DesktopChatModel[] = [
	{
		detail: "Small and quick",
		id: "gemma-4-e2b",
		model: "unsloth/gemma-4-E2B-it-GGUF",
		name: "Gemma 4 E2B",
		overhead: 1200 * MB,
		quants: gguf("gemma-4-E2B-it", [
			["Q8_0", 5048],
			["Q6_K", 4502],
			["Q5_K_M", 3356],
			["Q4_K_M", 3107],
			["Q3_K_M", 2537],
		]),
	},
	{
		detail: "Good answers on most computers",
		id: "gemma-4-e4b",
		model: "unsloth/gemma-4-E4B-it-GGUF",
		name: "Gemma 4 E4B",
		overhead: 1200 * MB,
		quants: gguf("gemma-4-E4B-it", [
			["Q8_0", 8193],
			["Q6_K", 7075],
			["Q5_K_M", 5482],
			["Q4_K_M", 4977],
			["Q3_K_M", 4058],
		]),
	},
	{
		detail: "Better answers, needs a graphics card",
		id: "gemma-4-12b",
		model: "unsloth/gemma-4-12b-it-GGUF",
		name: "Gemma 4 12B",
		overhead: 1500 * MB,
		quants: gguf("gemma-4-12b-it", [
			["Q8_0", 12_670],
			["Q6_K", 9786],
			["Q5_K_M", 8414],
			["Q4_K_M", 7122],
			["Q3_K_M", 5694],
		]),
	},
	{
		detail: "The best answers, needs 32 GB or more",
		id: "gemma-4-26b",
		model: "unsloth/gemma-4-26B-A4B-it-GGUF",
		name: "Gemma 4 26B",
		overhead: 2000 * MB,
		quants: gguf("gemma-4-26B-A4B-it", [
			["Q8_0", 26_860],
			["UD-Q6_K", 23_172],
			["UD-Q5_K_M", 21_150],
			["UD-Q4_K_M", 16_948],
			["UD-Q3_K_M", 12_728],
		]),
	},
];

export const DEFAULT_DESKTOP_CHAT_MODEL = "gemma-4-e4b";

export const desktopChatModelById = (
	id: string | null
): DesktopChatModel | null =>
	DESKTOP_CHAT_MODELS.find((model) => model.id === id) ?? null;

/** What the desktop app found about this computer (src-tauri/src/llm.rs). */
export interface Machine {
	/** Memory in bytes. */
	ram: number;
	/** Shares its memory with the graphics chip (Apple silicon). */
	unified: boolean;
	/** The largest graphics card's own memory in bytes; 0 with none. */
	vram: number;
}

/** A graphics card with less memory than this does not count: it is built into the processor. */
const MIN_VRAM = 2000 * MB;

/** Runs on the processor alone. */
export const cpuOnly = (machine: Machine): boolean =>
	!machine.unified && machine.vram < MIN_VRAM;

/**
 * Memory a model may use. On Apple silicon the graphics chip can take about
 * 70% of memory. Elsewhere llama.cpp puts what fits on the graphics card and
 * the rest in memory, of which it leaves over half to the system and other apps.
 */
const usable = (machine: Machine): number =>
	machine.unified
		? machine.ram * 0.7
		: (cpuOnly(machine) ? 0 : machine.vram * 0.9) + machine.ram * 0.45;

/** Above 4 bits a processor gets slower for little gain, so it stops there. */
const CPU_BEST = "Q4_K_M";

/**
 * The most exact quantization of `model` this computer runs well, or null when
 * even the smallest does not fit.
 */
export const pickQuant = (
	model: DesktopChatModel,
	machine: Machine
): Quant | null => {
	const room = usable(machine);
	const start = cpuOnly(machine)
		? Math.max(
				0,
				model.quants.findIndex((quant) => quant.name === CPU_BEST)
			)
		: 0;
	return (
		model.quants
			.slice(start)
			.find((quant) => quant.size + model.overhead <= room) ?? null
	);
};

/** Gemma 4 E4B, or E2B on a computer E4B does not fit. */
export const defaultDesktopModel = (machine: Machine | null): string => {
	const preferred = desktopChatModelById(DEFAULT_DESKTOP_CHAT_MODEL);
	if (!(machine && preferred) || pickQuant(preferred, machine)) {
		return DEFAULT_DESKTOP_CHAT_MODEL;
	}
	return "gemma-4-e2b";
};

/** The file to run for `model`: the picked quantization, or the smallest when none fits. */
export const quantFor = (
	model: DesktopChatModel,
	machine: Machine | null
): Quant => {
	const smallest = model.quants.at(-1) as Quant;
	if (!machine) {
		return model.quants.find((quant) => quant.name === CPU_BEST) ?? smallest;
	}
	return pickQuant(model, machine) ?? smallest;
};

/** "16 GB" from bytes, rounded to whole gigabytes the way computers are sold. */
export const memoryLabel = (bytes: number): string =>
	`${Math.round(bytes / 1024 ** 3)} GB`;

/** Where the GGUF file downloads from. */
export const ggufUrl = (model: DesktopChatModel, quant: Quant): string =>
	`https://huggingface.co/${model.model}/resolve/main/${quant.file}`;
