/// <reference lib="webworker" />
import {
	AutoModelForCausalLM,
	AutoTokenizer,
	InterruptableStoppingCriteria,
	type PreTrainedModel,
	type PreTrainedTokenizer,
	TextStreamer,
} from "@huggingface/transformers";
import type { WebChatModel } from "@/lib/chat-models";
import { setUpModelDownloads } from "@/lib/model-hub";

/**
 * Runs a small chat model in the browser, off the main thread, the way the
 * transformers.js WebGPU demos do. Messages: `load` downloads (or reads from
 * the cache) and starts a model, `generate` streams an answer, `stop` ends it.
 */

export interface WorkerMessage {
	content: string;
	role: "assistant" | "system" | "user";
}

export type ChatRequest =
	| { id: number; model: WebChatModel; type: "load" }
	| { id: number; messages: WorkerMessage[]; type: "generate" }
	| { type: "stop" };

export type ChatReply =
	| { id: number; loaded: number; total: number; type: "progress" }
	| { id: number; text: string; type: "piece" }
	| { id: number; type: "done" }
	| { id: number; message: string; type: "error" };

setUpModelDownloads();

const MAX_NEW_TOKENS = 1024;

const scope = self as unknown as DedicatedWorkerGlobalScope;
const stopping = new InterruptableStoppingCriteria();
let loaded: { model: PreTrainedModel; tokenizer: PreTrainedTokenizer } | null =
	null;

const post = (reply: ChatReply) => scope.postMessage(reply);

/** The graphics card when the browser offers one, with 16-bit maths when it can. */
const pickDevice = async (): Promise<{
	device: "wasm" | "webgpu";
	dtype: "q4" | "q4f16";
}> => {
	const { gpu } = navigator as Navigator & {
		gpu?: {
			requestAdapter: () => Promise<{
				features: { has: (name: string) => boolean };
			} | null>;
		};
	};
	try {
		const adapter = await gpu?.requestAdapter();
		if (adapter) {
			return {
				device: "webgpu",
				dtype: adapter.features.has("shader-f16") ? "q4f16" : "q4",
			};
		}
	} catch {
		// No graphics card for the page: run on the processor.
	}
	return { device: "wasm", dtype: "q4" };
};

const load = async (request: Extract<ChatRequest, { type: "load" }>) => {
	const { device, dtype } = await pickDevice();
	const progress_callback = (info: {
		loaded?: number;
		status: string;
		total?: number;
	}) => {
		if (info.status === "progress_total") {
			post({
				id: request.id,
				loaded: info.loaded ?? 0,
				total: info.total ?? 0,
				type: "progress",
			});
		}
	};
	const [tokenizer, model] = await Promise.all([
		AutoTokenizer.from_pretrained(request.model.model),
		AutoModelForCausalLM.from_pretrained(request.model.model, {
			device,
			dtype,
			progress_callback,
		}),
	]);
	loaded = { model, tokenizer };
};

const generate = async (
	request: Extract<ChatRequest, { type: "generate" }>
) => {
	if (!loaded) {
		throw new Error("The chat model is not loaded");
	}
	const { model, tokenizer } = loaded;
	// The template gets the extra options too: Qwen3 answers at once instead of
	// thinking aloud first; other models ignore it.
	const options = {
		add_generation_prompt: true,
		enable_thinking: false,
		return_dict: true,
	} as const;
	const inputs = tokenizer.apply_chat_template(
		request.messages,
		options
	) as Record<string, unknown>;
	const streamer = new TextStreamer(tokenizer, {
		callback_function: (text: string) => {
			if (text) {
				post({ id: request.id, text, type: "piece" });
			}
		},
		skip_prompt: true,
		skip_special_tokens: true,
	});
	stopping.reset();
	await model.generate({
		...inputs,
		do_sample: true,
		max_new_tokens: MAX_NEW_TOKENS,
		repetition_penalty: 1.05,
		stopping_criteria: stopping,
		streamer,
		temperature: 0.7,
		top_k: 20,
	});
};

let queue: Promise<void> = Promise.resolve();

scope.onmessage = (event: MessageEvent<ChatRequest>) => {
	const request = event.data;
	if (request.type === "stop") {
		stopping.interrupt();
		return;
	}
	queue = queue.then(async () => {
		try {
			await (request.type === "load" ? load(request) : generate(request));
			post({ id: request.id, type: "done" });
		} catch (error) {
			post({
				id: request.id,
				message: error instanceof Error ? error.message : String(error),
				type: "error",
			});
		}
	});
};
