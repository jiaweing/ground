import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	embedNative,
	giveUpNative,
	loadNative,
	nativeBuild,
	nativeFiles,
	releaseNative,
} from "../src/lib/embed-native";
import {
	type NativeBuild,
	PRESETS,
	presetById,
} from "../src/lib/search-models";

const PORT = 4321;
const realFetch = globalThis.fetch;
const realWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const build: NativeBuild = {
	build: "llama-q8",
	file: "model.gguf",
	url: "https://huggingface.co/a/b/resolve/main/model.gguf",
	width: 2,
};

/** What the page asked the shell, in order. */
let asked: { args: unknown; command: string }[] = [];
/** What the page sent to the server. */
let sent: string[] = [];
const user = {};

const shell = (answers: Record<string, unknown> = {}) => {
	const invoke = (command: string, args: unknown) => {
		asked.push({ args, command });
		return Promise.resolve(
			{ llm_files: ["model.gguf"], llm_start: PORT, ...answers }[command]
		);
	};
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: { __TAURI_INTERNALS__: { invoke } },
	});
};

const server = (answer: (text: string) => Response) => {
	globalThis.fetch = ((_url: string, { body }: { body: string }) => {
		const [text = ""] = JSON.parse(body).input;
		sent.push(text);
		return Promise.resolve(answer(text));
	}) as unknown as typeof fetch;
};

const vector = (...embedding: unknown[]) =>
	Response.json({ data: [{ embedding, index: 0 }] });

const commands = () => asked.map(({ command }) => command);

beforeEach(() => {
	asked = [];
	sent = [];
	shell();
});

afterEach(() => {
	releaseNative(user);
	globalThis.fetch = realFetch;
	if (realWindow) {
		Object.defineProperty(globalThis, "window", realWindow);
	} else {
		Reflect.deleteProperty(globalThis, "window");
	}
});

describe("the search model outside the window", () => {
	test("gives one vector for each text, in order", async () => {
		server((text) => vector(text.length, 0.5));
		expect(await embedNative(user, build, ["a", "bcd"])).toEqual([
			[1, 0.5],
			[3, 0.5],
		]);
		expect(asked).toEqual([
			{
				args: { file: build.file, job: "search", url: build.url },
				command: "llm_start",
			},
		]);
	});

	test("cuts a text the model cannot take at its end", async () => {
		server((input) =>
			input.length > 60
				? new Response("input (99 tokens) is too large to process.", {
						status: 500,
					})
				: vector(1, 0)
		);
		const text = "0123456789".repeat(10);
		expect(await embedNative(user, build, [text])).toEqual([[1, 0]]);
		expect(sent).toEqual([text, text.slice(0, 75), text.slice(0, 56)]);
	});

	test("sends no half of an emoji", async () => {
		server(() => vector(1, 0));
		await embedNative(user, build, ["a\u{1f600}".slice(0, 2)]);
		expect(sent).toEqual(["a\ufffd"]);
	});

	test.each([
		["too few numbers", () => vector(1)],
		["something that is no number", () => vector(1, null)],
		["nothing", () => Response.json({})],
		["an error", () => new Response("no", { status: 500 })],
	])("does not start with a server that gives %s", async (_name, answer) => {
		server(answer);
		await expect(loadNative(user, build)).rejects.toThrow("llama-server");
	});

	test("ends with the last one that uses it", async () => {
		server(() => vector(1, 0));
		const other = {};
		await embedNative(user, build, ["a"]);
		await embedNative(other, build, ["b"]);
		releaseNative(user);
		expect(commands()).not.toContain("llm_cancel");
		releaseNative(other);
		releaseNative(other);
		expect(commands().filter((name) => name === "llm_cancel")).toHaveLength(1);
	});

	test("does not start for somebody who stopped meanwhile", async () => {
		server(() => vector(1, 0));
		const work = embedNative(user, build, ["a"]);
		releaseNative(user);
		await expect(work).rejects.toThrow("Stopped");
		expect(commands()).toEqual(["llm_cancel"]);
	});
});

describe("which engine reads", () => {
	test("each build has its own name", () => {
		for (const { build: inWindow, native } of PRESETS) {
			if (native) {
				expect(native.build).not.toBe(inWindow);
				expect(native.url.endsWith(`/${native.file}`)).toBe(true);
			}
		}
	});

	// Last: the page does not go back to llama.cpp before it is loaded again.
	test("llama.cpp on a computer until it does not run, else the window", async () => {
		const preset = presetById("default");
		if (!preset) {
			throw new Error("No default model");
		}
		expect(nativeBuild(preset)).toBe(preset.native);
		expect(await nativeFiles()).toEqual(new Set(["model.gguf"]));
		const inApp = globalThis.window;
		Object.defineProperty(globalThis, "window", {
			configurable: true,
			value: {},
		});
		expect(nativeBuild(preset)).toBeUndefined();
		expect(await nativeFiles()).toEqual(new Set());
		Object.defineProperty(globalThis, "window", {
			configurable: true,
			value: inApp,
		});
		giveUpNative(new Error("it did not start"));
		giveUpNative(new Error("again"));
		expect(nativeBuild(preset)).toBeUndefined();
		const notes = commands().filter((name) => name === "problem_note");
		expect(notes).toHaveLength(1);
	});
});
