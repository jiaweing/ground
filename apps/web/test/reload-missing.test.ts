import { beforeEach, describe, expect, test } from "bun:test";
import { WATCH_MISSING } from "@/lib/reload-missing";

const MINUTE = 60_000;
let now = 0;
let online = true;
let kept: Map<string, string>;

/** Loads the page once: the script runs, and its timers and reloads are noted. */
const load = () => {
	const page = { reloads: 0, waits: [] as number[] };
	const view: { groundReload?: () => boolean } = {};
	const run = new Function(
		"window",
		"sessionStorage",
		"navigator",
		"location",
		"Date",
		"setTimeout",
		"addEventListener",
		WATCH_MISSING
	);
	run(
		view,
		{
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => kept.set(key, value),
		},
		{ onLine: online },
		{
			reload: () => {
				page.reloads += 1;
			},
		},
		{ now: () => now },
		(after: () => void, ms: number) => {
			page.waits.push(ms);
			now += ms;
			after();
		},
		() => undefined
	);
	return { ...view, page };
};

beforeEach(() => {
	now = 1_767_330_000_000;
	online = true;
	kept = new Map();
});

describe("a page that misses a file", () => {
	test("loads again three times, each after a longer wait, then stops", () => {
		const waits: number[] = [];
		for (const _ of [1, 2, 3]) {
			const { groundReload, page } = load();
			expect(groundReload?.()).toBe(true);
			expect(page.reloads).toBe(1);
			waits.push(...page.waits);
		}
		expect(waits).toEqual([2000, 10_000, 40_000]);
		const { groundReload, page } = load();
		expect(groundReload?.()).toBe(false);
		expect(page.reloads).toBe(0);
	});

	test("plans one reload for many missing files", () => {
		const { groundReload, page } = load();
		groundReload?.();
		expect(groundReload?.()).toBe(true);
		expect(page.waits).toEqual([2000]);
	});

	test("starts over when the last time was long ago", () => {
		kept.set("ground:reloads", JSON.stringify([3, now - 6 * MINUTE]));
		expect(load().groundReload?.()).toBe(true);
	});

	test("does not try without a connection", () => {
		online = false;
		expect(load().groundReload?.()).toBe(false);
	});
});
