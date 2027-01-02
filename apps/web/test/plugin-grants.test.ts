import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { readManifest } from "@ground/plugin-api/manifest";
import { NO_PERMISSIONS } from "@ground/plugin-api/permissions";
import {
	clearData,
	type Grant,
	grantOf,
	isOn,
	readData,
	saveGrant,
	settingsOf,
	writeData,
} from "../src/lib/plugins/grants";
import { anyPluginOn } from "../src/lib/plugins/state";
import type { Workspace } from "../src/lib/workspace";

const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
let kept = new Map<string, string>();
const here = { id: "here" } as Workspace;
const there = { id: "there" } as Workspace;
const GRANT: Grant = {
	hash: "abc",
	on: true,
	permissions: NO_PERMISSIONS,
	repo: null,
	settings: {},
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

describe("a plugin is on", () => {
	test("only after a yes, and only with the same files", () => {
		expect(isOn(grantOf(here, "one"), "abc")).toBe(false);
		saveGrant(here, "one", GRANT);
		expect(isOn(grantOf(here, "one"), "abc")).toBe(true);
		expect(isOn(grantOf(here, "one"), "abd")).toBe(false);
		saveGrant(here, "one", { ...GRANT, on: false });
		expect(isOn(grantOf(here, "one"), "abc")).toBe(false);
	});

	test("in one workspace, not in the next", () => {
		saveGrant(here, "one", GRANT);
		expect(grantOf(there, "one")).toBeNull();
		expect(anyPluginOn(here)).toBe(true);
		expect(anyPluginOn(there)).toBe(false);
	});

	test("until it is forgotten", () => {
		saveGrant(here, "one", GRANT);
		saveGrant(here, "one", null);
		expect(grantOf(here, "one")).toBeNull();
		expect(kept.size).toBe(0);
	});

	test("not with what cannot be read", () => {
		for (const text of ["{", "[]", "null", '{"one":{"on":true}}']) {
			kept.set("ground:plugins:here", text);
			expect(grantOf(here, "one")).toBeNull();
		}
	});

	test("still, when what is kept of another cannot be read", () => {
		kept.set(
			"ground:plugins:here",
			JSON.stringify({ one: GRANT, two: { on: true } })
		);
		expect(grantOf(here, "one")).toEqual(GRANT);
		expect(grantOf(here, "two")).toBeNull();
	});
});

describe("what a plugin keeps", () => {
	test("is its own", () => {
		writeData(here, "one", "key", { a: [1, null] });
		expect(readData(here, "one", "key")).toEqual({ a: [1, null] });
		expect(readData(here, "two", "key")).toBeNull();
		expect(readData(there, "one", "key")).toBeNull();
		clearData(here, "one");
		expect(readData(here, "one", "key")).toBeNull();
	});

	test("has a limit, and what was there stays", () => {
		writeData(here, "one", "key", "first");
		expect(() => writeData(here, "one", "key", "x".repeat(70_000))).toThrow(
			"64 KB"
		);
		expect(readData(here, "one", "key")).toBe("first");
	});

	test("can have any key", () => {
		for (const key of ["__proto__", "constructor", "toString"]) {
			expect(readData(here, "one", key)).toBeNull();
			writeData(here, "one", key, key);
			expect(readData(here, "two", key)).toBeNull();
		}
		expect({}.constructor).toBe(Object);
	});
});

test("a setting that does not fit gives the one the plugin starts with", () => {
	const manifest = readManifest(
		JSON.stringify({
			id: "one-two",
			name: "One two",
			settings: [
				{ default: 5, key: "goal", label: "Goal", max: 9, type: "number" },
				{
					key: "size",
					label: "Size",
					options: [
						{ label: "Small", value: "s" },
						{ label: "Large", value: "l" },
					],
					type: "select",
				},
				{ default: true, key: "bold", label: "Bold", type: "toggle" },
			],
			version: "1.0.0",
		})
	);
	const START = { bold: true, goal: 5, size: "s" };
	expect(settingsOf(manifest, null)).toEqual(START);
	const chosen = (settings: Grant["settings"]) =>
		settingsOf(manifest, { ...GRANT, settings });
	expect(chosen({ bold: false, goal: 9, size: "l" })).toEqual({
		bold: false,
		goal: 9,
		size: "l",
	});
	expect(chosen({ bold: "no", goal: 10, other: 1, size: "xl" })).toEqual(START);
});
