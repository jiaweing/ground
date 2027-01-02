import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createMemory } from "../src/lib/memory";
import {
	EMOJI,
	followMoves,
	memoryOf,
	OPENED,
	PLACES,
	readRecent,
	rememberEmoji,
	rememberRecent,
	SEARCHES,
	TOP_LEVEL,
} from "../src/lib/recent";
import type { Workspace } from "../src/lib/workspace";

const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
let kept = new Map<string, string>();
let made = 0;

/** A memory stays for as long as the app, so each test has its own workspaces. */
const newWorkspace = (): Workspace => {
	made += 1;
	return { id: `workspace-${made}` } as Workspace;
};

beforeEach(() => {
	kept = new Map();
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		value: {
			getItem: (key: string) => kept.get(key) ?? null,
			removeItem: (key: string) => kept.delete(key),
			setItem: (key: string, value: string) => kept.set(key, value),
		},
	});
});
afterAll(() => {
	if (before) {
		Object.defineProperty(globalThis, "localStorage", before);
	} else {
		Reflect.deleteProperty(globalThis, "localStorage");
	}
});

const recentOf = (workspace: Workspace, name: string) =>
	memoryOf(workspace)
		.listOf(name)
		.recent.map(({ id }) => id);

describe("what was used last", () => {
	test("is first, also after a reload", () => {
		const here = newWorkspace();
		memoryOf(here).add(PLACES, { id: "Notes.md" });
		memoryOf(here).add(PLACES, { id: "Plan.md" });
		const reloaded = createMemory({ key: `ground:memory:${here.id}` });
		expect(reloaded.listOf(PLACES).recent).toEqual([
			{ id: "Plan.md" },
			{ id: "Notes.md" },
		]);
	});

	test("does not show in another workspace", () => {
		const here = newWorkspace();
		const there = newWorkspace();
		rememberRecent(here, "Plan.md");
		rememberEmoji(here, "🚀");
		memoryOf(here).pin(PLACES, { id: "Plan.md" });
		expect(readRecent(there)).toEqual([]);
		expect(recentOf(there, EMOJI)).toEqual([]);
		expect(memoryOf(there).listOf(PLACES).pinned).toEqual([]);
	});
});

describe("lists from before", () => {
	test("keep the recent pages of their workspace", () => {
		const here = newWorkspace();
		kept.set(`ground:recent:${here.id}`, JSON.stringify(["a.md", "b.md"]));
		rememberRecent(here, "c.md");
		expect(readRecent(here)).toEqual(["c.md", "a.md", "b.md"]);
		expect(readRecent(newWorkspace())).toEqual([]);
	});

	test("give every workspace the recent emoji", () => {
		const here = newWorkspace();
		kept.set("ground.recentEmoji", JSON.stringify(["🚀", "👋🏽"]));
		rememberEmoji(here, "✨");
		expect(recentOf(here, EMOJI)).toEqual(["✨", "🚀", "👋🏽"]);
		expect(recentOf(newWorkspace(), EMOJI)).toEqual(["🚀", "👋🏽"]);
	});
});

describe("a page that moved", () => {
	test("stays recent and pinned, with the pages inside it", () => {
		const here = newWorkspace();
		for (const path of ["Notes.md", "Plan/Budget.md", "Plan.md"]) {
			rememberRecent(here, path);
		}
		memoryOf(here).pin(OPENED, { id: "Plan.md" });
		memoryOf(here).add(PLACES, { id: "Plan.md" });
		memoryOf(here).add(PLACES, { id: TOP_LEVEL });
		memoryOf(here).add(SEARCHES, { id: "plan.md" });
		followMoves(here, "Plan.md", "Work/Plan.md");
		expect(readRecent(here)).toEqual([
			"Work/Plan.md",
			"Work/Plan/Budget.md",
			"Notes.md",
		]);
		expect(memoryOf(here).listOf(OPENED).pinned).toEqual([
			{ id: "Work/Plan.md" },
		]);
		expect(recentOf(here, PLACES)).toEqual([TOP_LEVEL, "Work/Plan.md"]);
		expect(recentOf(here, SEARCHES)).toEqual(["plan.md"]);
	});
});
