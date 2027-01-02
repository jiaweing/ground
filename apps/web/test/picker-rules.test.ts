import { describe, expect, test } from "bun:test";
import { type EmojiGroup, searchEmoji } from "../src/lib/emoji";
import { createMemory } from "../src/lib/memory";
import { forgetRecent, search, topOf } from "../src/lib/picker-rules";

const idOf = (one: string) => one;
const LIST = "list";

describe("the rows with no search", () => {
	test("are recent ones, pinned ones and the rest, each once", () => {
		const all = ["a", "b", "c", "d"];
		const top = topOf({
			all,
			idOf,
			pinned: ["c"],
			recent: ["c", "gone", "b"],
		});
		expect(top).toEqual({ pinned: ["c"], recent: ["b"], rest: ["a", "d"] });
	});

	test("have no more recent ones than asked for", () => {
		const top = topOf({ all: ["a", "b"], idOf, recent: ["b", "a"] }, 1);
		expect(top).toEqual({ pinned: [], recent: ["b"], rest: ["a"] });
	});
});

describe("the hits of a search", () => {
	const hits = (all: string[], recent: string[]) =>
		search({ all, idOf, recent }, "plan", (name) => ({ name })).map(
			({ one }) => one
		);

	test("list the one used last first, of those that fit as well", () => {
		expect(hits(["Plan a", "Plan b"], ["Plan b"])).toEqual([
			"Plan b",
			"Plan a",
		]);
	});

	test("list a better name above one used last", () => {
		expect(hits(["Plan b", "Plan"], ["Plan b"])).toEqual(["Plan", "Plan b"]);
	});
});

describe("searching emoji", () => {
	const groups: EmojiGroup[] = [
		{
			emojis: [
				{ id: "ship", name: "Ship", skins: ["🚢"], words: ["rocket"] },
				{ id: "rocket", name: "Rocket", skins: ["🚀"], words: ["launch"] },
				{ id: "wave", name: "Hand wave", skins: ["👋", "👋🏻"], words: [] },
				{ id: "raised", name: "Hand raised", skins: ["✋"], words: [] },
			],
			id: "all",
			label: "All",
		},
	];
	const ids = (text: string, recent: string[] = []) =>
		searchEmoji(groups, text, recent).map(({ id }) => id);

	test("finds them by name, then by keyword, and by the emoji itself", () => {
		expect(ids("rocket")).toEqual(["rocket", "ship"]);
		expect(ids("🚀")).toEqual(["rocket"]);
	});

	test("knows a recent one in any skin tone", () => {
		expect(ids("hand")).toEqual(["wave", "raised"]);
		expect(ids("hand", ["✋"])).toEqual(["raised", "wave"]);
		expect(ids("hand", ["👋🏻", "✋"])).toEqual(["wave", "raised"]);
	});
});

describe("forgetting", () => {
	const filled = () => {
		const memory = createMemory({ key: "picker-rules" });
		for (const id of ["c", "b", "a"]) {
			memory.add(LIST, { id });
		}
		const ids = () => memory.listOf(LIST).recent.map(({ id }) => id);
		return { ids, memory };
	};

	test("takes out one row, and Undo puts it back in its place", () => {
		const { ids, memory } = filled();
		const undo = forgetRecent(memory, LIST, "b");
		expect(ids()).toEqual(["a", "c"]);
		undo();
		expect(ids()).toEqual(["a", "b", "c"]);
	});

	test("takes out all rows, and Undo puts them back under newer ones", () => {
		const { ids, memory } = filled();
		const undo = forgetRecent(memory, LIST);
		expect(ids()).toEqual([]);
		memory.add(LIST, { id: "new" });
		undo();
		expect(ids()).toEqual(["new", "a", "b", "c"]);
	});
});
