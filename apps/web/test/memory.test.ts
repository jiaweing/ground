import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createMemory, type Memory, NOTHING } from "../src/lib/memory";

const KEY = "memory";
const LIST = "list";
const before = ["localStorage", "window"].map(
	(name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
);
let kept = new Map<string, string>();
let isFull = false;

beforeEach(() => {
	kept = new Map();
	isFull = false;
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value: {
			getItem: (key: string) => kept.get(key) ?? null,
			removeItem: (key: string) => kept.delete(key),
			setItem: (key: string, value: string) => {
				if (isFull) {
					throw new Error("full");
				}
				kept.set(key, value);
			},
		},
	});
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: new EventTarget(),
	});
});
afterAll(() => {
	for (const [name, was] of before) {
		if (was) {
			Object.defineProperty(globalThis, name, was);
		} else {
			Reflect.deleteProperty(globalThis, name);
		}
	}
});

const fill = (memory: Memory, ...ids: string[]) => {
	for (const id of ids) {
		memory.add(LIST, { id });
	}
};
const recentOf = (memory: Memory, name = LIST) =>
	memory.listOf(name).recent.map(({ id }) => id);
const pinnedOf = (memory: Memory) =>
	memory.listOf(LIST).pinned.map(({ id }) => id);

describe("recent rows", () => {
	test("have the newest first, each once, and no more than `most`", () => {
		const memory = createMemory({ key: KEY, most: 3 });
		fill(memory, "a", "b", "a", "c", "d");
		expect(recentOf(memory)).toEqual(["d", "c", "a"]);
	});

	test("are still there after a reload, with their text", () => {
		createMemory({ key: KEY }).add(LIST, { id: "a", text: "A" });
		expect(createMemory({ key: KEY }).listOf(LIST).recent).toEqual([
			{ id: "a", text: "A" },
		]);
	});

	test("can be removed one by one, or all at once without the pins", () => {
		const memory = createMemory({ key: KEY });
		fill(memory, "a", "b", "c");
		memory.pin(LIST, { id: "p" });
		memory.remove(LIST, "b");
		expect(recentOf(memory)).toEqual(["c", "a"]);
		memory.clear(LIST);
		expect(recentOf(memory)).toEqual([]);
		expect(pinnedOf(memory)).toEqual(["p"]);
	});

	test("come back in their place, under what was added since", () => {
		const memory = createMemory({ key: KEY });
		fill(memory, "a", "b", "c");
		const { recent } = memory.listOf(LIST);
		memory.remove(LIST, "b");
		fill(memory, "d");
		memory.putBack(LIST, recent);
		expect(recentOf(memory)).toEqual(["d", "c", "b", "a"]);
	});
});

describe("pins", () => {
	test("keep their order, and a second press takes one away", () => {
		const memory = createMemory({ key: KEY });
		memory.pin(LIST, { id: "a" });
		memory.pin(LIST, { id: "b" });
		expect(pinnedOf(memory)).toEqual(["a", "b"]);
		memory.pin(LIST, { id: "a" });
		expect(pinnedOf(memory)).toEqual(["b"]);
	});
});

describe("new ids", () => {
	test("reach recent rows and pins of the named lists, each once", () => {
		const memory = createMemory({ key: KEY });
		fill(memory, "a", "b");
		memory.pin(LIST, { id: "a" });
		memory.add("other", { id: "a" });
		memory.rename([LIST], (id) => (id === "a" ? "b" : id));
		expect(recentOf(memory)).toEqual(["b"]);
		expect(pinnedOf(memory)).toEqual(["b"]);
		expect(recentOf(memory, "other")).toEqual(["a"]);
	});
});

describe("a list from before", () => {
	const old = [{ key: "old", name: LIST }];
	const shared = [{ key: "old", name: LIST, shared: true }];

	test("is taken over once, and dropped", () => {
		kept.set("old", JSON.stringify(["a", "b", "a", 1]));
		const memory = createMemory({ key: KEY, old });
		expect(recentOf(memory)).toEqual(["a", "b"]);
		expect(kept.has("old")).toBe(false);
		expect(recentOf(createMemory({ key: KEY, old }))).toEqual(["a", "b"]);
	});

	test("stays when others take it over too, and does not come back", () => {
		kept.set("old", JSON.stringify(["a"]));
		const memory = createMemory({ key: KEY, old: shared });
		expect(recentOf(memory)).toEqual(["a"]);
		memory.clear(LIST);
		expect(recentOf(createMemory({ key: KEY, old: shared }))).toEqual([]);
		expect(recentOf(createMemory({ key: "two", old: shared }))).toEqual(["a"]);
	});

	test("is not dropped while the storage is full", () => {
		kept.set("old", JSON.stringify(["a"]));
		isFull = true;
		const memory = createMemory({ key: KEY, old });
		expect(recentOf(memory)).toEqual(["a"]);
		expect(kept.has("old")).toBe(true);
		isFull = false;
		fill(memory, "b");
		expect(recentOf(memory)).toEqual(["b", "a"]);
		expect(kept.has("old")).toBe(false);
	});
});

describe("the storage", () => {
	test("may hold broken text", () => {
		for (const text of ["{", "[]", '{"list":{"recent":[1,{"id":2}]}}']) {
			kept.set(KEY, text);
			expect(createMemory({ key: KEY }).listOf(LIST)).toEqual(NOTHING);
		}
	});

	test("may be full, then the rows are kept while the app is open", () => {
		const memory = createMemory({ key: KEY });
		isFull = true;
		fill(memory, "a", "b");
		expect(recentOf(memory)).toEqual(["b", "a"]);
		expect(kept.size).toBe(0);
	});
});

describe("listening", () => {
	test("hears changes here and in another tab, until it stops", () => {
		const memory = createMemory({ key: KEY });
		let heard = 0;
		const stop = memory.listen(() => {
			heard += 1;
		});
		const tell = (key: string) =>
			window.dispatchEvent(Object.assign(new Event("storage"), { key }));
		fill(memory, "a");
		tell(KEY);
		tell("something else");
		expect(heard).toBe(2);
		stop();
		fill(memory, "b");
		tell(KEY);
		expect(heard).toBe(2);
	});

	test("leaves the other lists the same object", () => {
		const memory = createMemory({ key: KEY });
		fill(memory, "a");
		const list = memory.listOf(LIST);
		memory.add("other", { id: "b" });
		expect(memory.listOf(LIST)).toBe(list);
	});
});
