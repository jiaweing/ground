"use client";

import { useSyncExternalStore } from "react";
import { isComputerApp } from "@/lib/desktop-folder";
import { startDesktopChat, streamWebChat } from "@/lib/local-chat";

/**
 * The chat model: one that runs on this device (the default, lib/local-chat.ts),
 * or one the user brings: which provider, where it runs, the key and the model
 * name. Kept in this browser's storage. Calls go straight from the app to the
 * provider.
 */

export type ChatProvider =
	| "anthropic"
	| "device"
	| "llamacpp"
	| "ollama"
	| "openai";

export interface ChatModelSettings {
	apiKey: string;
	baseUrl: string;
	model: string;
	provider: ChatProvider;
}

export interface ChatMessage {
	content: string;
	role: "assistant" | "user";
}

export const PROVIDERS: Record<
	ChatProvider,
	{ baseUrl: string; key: boolean; label: string }
> = {
	anthropic: {
		baseUrl: "https://api.anthropic.com/v1",
		key: true,
		label: "Anthropic",
	},
	device: { baseUrl: "", key: false, label: "On this device" },
	llamacpp: {
		baseUrl: "http://localhost:8080/v1",
		key: false,
		label: "llama.cpp",
	},
	ollama: { baseUrl: "http://localhost:11434/v1", key: false, label: "Ollama" },
	openai: {
		baseUrl: "https://api.openai.com/v1",
		key: true,
		label: "OpenAI-compatible",
	},
};

const STORE_KEY = "ground:chat-model";
const VERIFIED_KEY = "ground:chat-model-works";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_TOKENS = 2048;

export const emptySettings = (provider: ChatProvider): ChatModelSettings => ({
	apiKey: "",
	baseUrl: PROVIDERS[provider].baseUrl,
	model: "",
	provider,
});

/** The model that runs on this device, until another is picked. Its model "" means the default one. */
const ON_DEVICE: ChatModelSettings = emptySettings("device");

interface Saved {
	settings: ChatModelSettings | null;
	/** Set once a test or an answer came back from these settings. */
	works: boolean;
}

const isProvider = (value: unknown): value is ChatProvider =>
	typeof value === "string" && value in PROVIDERS;

const read = (): Saved => {
	if (typeof localStorage === "undefined") {
		return { settings: ON_DEVICE, works: true };
	}
	try {
		const raw = JSON.parse(
			localStorage.getItem(STORE_KEY) ?? "null"
		) as Partial<ChatModelSettings> | null;
		if (!(raw && isProvider(raw.provider))) {
			return { settings: ON_DEVICE, works: true };
		}
		if (raw.provider === "device") {
			return {
				settings: { ...ON_DEVICE, model: raw.model ?? "" },
				works: true,
			};
		}
		return {
			settings: {
				apiKey: raw.apiKey ?? "",
				baseUrl: raw.baseUrl ?? PROVIDERS[raw.provider].baseUrl,
				model: raw.model ?? "",
				provider: raw.provider,
			},
			works: localStorage.getItem(VERIFIED_KEY) === "1",
		};
	} catch {
		return { settings: ON_DEVICE, works: true };
	}
};

let current: Saved = { settings: null, works: false };
let loaded = false;
const listeners = new Set<() => void>();

const snapshot = (): Saved => {
	if (!loaded && typeof window !== "undefined") {
		current = read();
		loaded = true;
	}
	return current;
};

const SERVER: Saved = { settings: null, works: false };

const emit = () => {
	for (const listener of listeners) {
		listener();
	}
};

/** The saved chat model, and whether it has answered. */
export const useChatModel = (): Saved =>
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		snapshot,
		() => SERVER
	);

export const saveChatModel = (settings: ChatModelSettings | null): void => {
	if (settings) {
		localStorage.setItem(STORE_KEY, JSON.stringify(settings));
	} else {
		localStorage.removeItem(STORE_KEY);
	}
	localStorage.removeItem(VERIFIED_KEY);
	// The model on this device needs no test: it answers once downloaded.
	current = settings
		? { settings, works: settings.provider === "device" }
		: { settings: ON_DEVICE, works: true };
	loaded = true;
	emit();
};

/** Marks the saved settings as working, once a call came back. */
export const markWorks = (): void => {
	if (current.works || !current.settings) {
		return;
	}
	localStorage.setItem(VERIFIED_KEY, "1");
	current = { ...current, works: true };
	emit();
};

/** Whether the chat can be offered: the model on this device, or one set that has answered. */
export const chatReady = (saved: Saved): boolean =>
	saved.settings?.provider === "device" ||
	(saved.works && Boolean(saved.settings?.model));

const TRAILING_SLASH = /\/+$/;
const trimSlash = (url: string) => url.replace(TRAILING_SLASH, "");

const headers = (settings: ChatModelSettings): Record<string, string> => {
	const out: Record<string, string> = { "content-type": "application/json" };
	if (settings.provider === "anthropic") {
		out["x-api-key"] = settings.apiKey;
		out["anthropic-version"] = ANTHROPIC_VERSION;
		out["anthropic-dangerous-direct-browser-access"] = "true";
	} else if (settings.apiKey) {
		out.authorization = `Bearer ${settings.apiKey}`;
	}
	return out;
};

const baseOf = (settings: ChatModelSettings) =>
	trimSlash(
		settings.provider === "anthropic"
			? PROVIDERS.anthropic.baseUrl
			: settings.baseUrl || PROVIDERS[settings.provider].baseUrl
	);

/** The provider's own words for a failed call, or the status when it gave none. */
const failure = async (response: Response): Promise<Error> => {
	const text = await response.text().catch(() => "");
	let message = "";
	try {
		const body = JSON.parse(text) as {
			error?: string | { message?: string };
			message?: string;
		};
		message =
			(typeof body.error === "string" ? body.error : body.error?.message) ??
			body.message ??
			"";
	} catch {
		message = text.slice(0, 200);
	}
	return new Error(
		message || `The provider answered ${response.status} ${response.statusText}`
	);
};

/** A network failure in plain words: the usual cause is a server that is off or blocks the app. */
const unreachable = (settings: ChatModelSettings, cause: unknown): Error => {
	const local =
		settings.provider === "ollama" || settings.provider === "llamacpp";
	return new Error(
		local
			? `Could not reach ${PROVIDERS[settings.provider].label} at ${baseOf(settings)}. Check that it is running and allows requests from this app.`
			: `Could not reach ${baseOf(settings)}. Check the address and your connection.`,
		{ cause }
	);
};

const call = async (
	settings: ChatModelSettings,
	path: string,
	init: RequestInit
): Promise<Response> => {
	let response: Response;
	try {
		response = await fetch(`${baseOf(settings)}${path}`, {
			...init,
			headers: headers(settings),
		});
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") {
			throw error;
		}
		throw unreachable(settings, error);
	}
	if (!response.ok) {
		throw await failure(response);
	}
	return response;
};

/** Model names the provider offers, sorted. Empty when it has no list. */
export const listModels = async (
	settings: ChatModelSettings,
	signal?: AbortSignal
): Promise<string[]> => {
	const response = await call(settings, "/models", { method: "GET", signal });
	const body = (await response.json()) as { data?: { id?: string }[] };
	return (body.data ?? [])
		.map((model) => model.id ?? "")
		.filter(Boolean)
		.sort((a, b) => a.localeCompare(b));
};

/** Reads a server-sent event stream, one parsed `data:` payload at a time. */
async function* events(response: Response): AsyncGenerator<unknown> {
	const reader = response.body?.getReader();
	if (!reader) {
		return;
	}
	const decoder = new TextDecoder();
	let buffer = "";
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: stream chunks arrive in order
		const { done, value } = await reader.read();
		buffer += decoder.decode(value, { stream: !done });
		let cut = buffer.indexOf("\n");
		while (cut >= 0) {
			const line = buffer.slice(0, cut).trim();
			buffer = buffer.slice(cut + 1);
			if (line.startsWith("data:")) {
				const data = line.slice(5).trim();
				if (data && data !== "[DONE]") {
					try {
						yield JSON.parse(data);
					} catch {
						// A keep-alive or a partial line; the next one carries on.
					}
				}
			}
			cut = buffer.indexOf("\n");
		}
		if (done) {
			return;
		}
	}
}

interface OpenAIChunk {
	choices?: { delta?: { content?: string | null } }[];
	error?: { message?: string };
}

interface AnthropicEvent {
	delta?: { text?: string; type?: string };
	error?: { message?: string };
	type?: string;
}

/**
 * Streams an answer. `onText` gets each new piece as it arrives; the promise ends with the
 * whole answer. Abort the signal to stop it.
 */
export const streamChat = async (
	settings: ChatModelSettings,
	system: string,
	messages: readonly ChatMessage[],
	onText: (piece: string) => void,
	signal?: AbortSignal
): Promise<string> => {
	let answer = "";
	const take = (piece: string | null | undefined) => {
		if (piece) {
			answer += piece;
			onText(piece);
		}
	};
	if (settings.provider === "device" && isComputerApp()) {
		// llama-server on this computer speaks the same API as OpenAI.
		const { baseUrl, file } = await startDesktopChat(settings.model);
		return streamChat(
			{ apiKey: "", baseUrl, model: file, provider: "llamacpp" },
			system,
			messages,
			onText,
			signal
		);
	}
	if (settings.provider === "device") {
		await streamWebChat(settings.model, system, messages, take, signal);
		return answer;
	}
	if (settings.provider === "anthropic") {
		const response = await call(settings, "/messages", {
			body: JSON.stringify({
				max_tokens: MAX_TOKENS,
				messages,
				model: settings.model,
				stream: true,
				system,
			}),
			method: "POST",
			signal,
		});
		for await (const event of events(response)) {
			const data = event as AnthropicEvent;
			if (data.type === "error") {
				throw new Error(
					data.error?.message ?? "The provider stopped the answer"
				);
			}
			if (data.type === "content_block_delta") {
				take(data.delta?.text);
			}
		}
	} else {
		const response = await call(settings, "/chat/completions", {
			body: JSON.stringify({
				messages: [{ content: system, role: "system" }, ...messages],
				model: settings.model,
				stream: true,
			}),
			method: "POST",
			signal,
		});
		for await (const event of events(response)) {
			const data = event as OpenAIChunk;
			if (data.error) {
				throw new Error(
					data.error.message ?? "The provider stopped the answer"
				);
			}
			take(data.choices?.[0]?.delta?.content);
		}
	}
	return answer;
};

/** A one-word round trip to check the settings. Resolves when the model answered. */
export const testChatModel = async (
	settings: ChatModelSettings,
	signal?: AbortSignal
): Promise<void> => {
	const answer = await streamChat(
		settings,
		"Reply with the single word OK.",
		[{ content: "Test", role: "user" }],
		() => undefined,
		signal
	);
	if (!answer.trim()) {
		throw new Error("The model sent back an empty answer");
	}
};
