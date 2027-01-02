import { scrub } from "@ground/core/problems/scrub";
import { invoke, isComputerApp } from "@/lib/desktop-folder";
import type { NativeBuild, SearchPreset } from "@/lib/search-models";

/**
 * A search model outside the window, in the desktop app on a computer: the
 * shell (src-tauri/src/llm.rs) runs llama.cpp's server with it, and this asks
 * the server for vectors. In the window the same model takes over 1 GB and
 * reads one or two passages a second (scripts/perf/search-model.ts).
 */

/** Which of the shell's two servers: the other one is for the chat model. */
const JOB = "search";
/** One text, on a slow computer that does something else as well. */
const ANSWER_MS = 120_000;
const PROGRESS_MS = 500;
/** The server's two ways to say that a text has more tokens than the model takes. */
const TOO_LONG = /is too large to process|exceeds the available context/;

interface Progress {
	loaded: number;
	total: number;
}

/** Set once the server did not run: the window runs the model until the app starts again. */
let gaveUp = false;
/** Who uses the server now. It ends with the last one. */
const users = new Set<object>();
let stopping: Promise<unknown> = Promise.resolve();

/** How llama.cpp runs the model, or nothing where the window runs it. */
export const nativeBuild = (preset: SearchPreset): NativeBuild | undefined =>
	!gaveUp && isComputerApp() ? preset.native : undefined;

/** Lets the window run the model from here on. The reason goes to the app's log. */
export const giveUpNative = (error: unknown): void => {
	if (gaveUp) {
		return;
	}
	gaveUp = true;
	const reason = error instanceof Error ? error.message : String(error);
	invoke("problem_note", {
		text: scrub(`The search model runs in the window: ${reason}`),
	}).catch(() => undefined);
};

/** Ends the server, its memory and its download, once `user` was the last to use it. */
export const releaseNative = (user: object): void => {
	if (users.delete(user) && users.size === 0) {
		stopping = invoke("llm_cancel", { job: JOB }).catch(() => undefined);
	}
};

/**
 * The port of the server. Quick while it runs; it starts again when it ended,
 * and the first time the model is downloaded.
 */
const serverPort = async (
	user: object,
	{ file, url }: NativeBuild
): Promise<number> => {
	users.add(user);
	await stopping;
	if (!users.has(user)) {
		throw new Error("Stopped");
	}
	return invoke<number>("llm_start", { file, job: JOB, url });
};

/** Half an emoji, where a passage was cut, is not valid JSON for the server. */
const whole = (text: string): string =>
	new TextDecoder().decode(new TextEncoder().encode(text));

const vectorOf = async (
	port: number,
	native: NativeBuild,
	text: string
): Promise<number[]> => {
	const response = await fetch(`http://127.0.0.1:${port}/v1/embeddings`, {
		body: JSON.stringify({ encoding_format: "float", input: [whole(text)] }),
		headers: { "Content-Type": "application/json" },
		method: "POST",
		signal: AbortSignal.timeout(ANSWER_MS),
	});
	if (!response.ok) {
		const problem = await response.text();
		if (TOO_LONG.test(problem) && text.length > 1) {
			// The window's tokenizer cuts a long text at the end as well.
			return vectorOf(
				port,
				native,
				text.slice(0, Math.floor(text.length * 0.75))
			);
		}
		// Without its words: they can hold a piece of the page.
		throw new Error(`llama-server answered ${response.status}`);
	}
	const answer: { data?: { embedding?: unknown }[] } = await response.json();
	const vector = answer.data?.[0]?.embedding;
	if (
		!(
			Array.isArray(vector) &&
			vector.length === native.width &&
			vector.every((value) => Number.isFinite(value))
		)
	) {
		throw new Error("llama-server gave no usable vector");
	}
	return vector;
};

/** The texts as vectors of length 1, with all of the model's numbers. */
export const embedNative = async (
	user: object,
	native: NativeBuild,
	texts: readonly string[]
): Promise<number[][]> => {
	const port = await serverPort(user, native);
	const vectors: number[][] = [];
	for (const text of texts) {
		// biome-ignore lint/performance/noAwaitInLoops: the server reads one text at a time
		vectors.push(await vectorOf(port, native, text));
	}
	return vectors;
};

/** Starts the server, with a first download when needed, and checks that it answers this page. */
export const loadNative = async (
	user: object,
	native: NativeBuild,
	progress?: (loaded: number, total: number) => void
): Promise<void> => {
	const timer = setInterval(() => {
		invoke<Progress | null>("llm_progress", { job: JOB }).then(
			(now) => now && progress?.(now.loaded, now.total),
			() => undefined
		);
	}, PROGRESS_MS);
	try {
		await embedNative(user, native, ["Ready"]);
	} finally {
		clearInterval(timer);
	}
};

/** The downloaded models for llama.cpp, by file name. None outside the desktop app. */
export const nativeFiles = async (): Promise<ReadonlySet<string>> =>
	new Set(
		isComputerApp()
			? await invoke<string[]>("llm_files", { job: JOB }).catch(() => [])
			: []
	);

/** Deletes downloaded models. The one that runs stays. */
export const deleteNative = async (
	builds: readonly NativeBuild[]
): Promise<void> => {
	if (isComputerApp() && builds.length > 0) {
		await invoke("llm_delete", {
			files: builds.map(({ file }) => file),
			job: JOB,
		});
	}
};
