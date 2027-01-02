import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { compareVersions, isPluginId, readManifest } from "../src/manifest";

const GOOD = { id: "word-count", name: "Word count", version: "1.0.0" };
const read = (changes: Record<string, unknown>) =>
	readManifest(JSON.stringify({ ...GOOD, ...changes }));

test("a manifest without permissions asks for nothing", () => {
	expect(read({}).permissions).toEqual({
		ai: false,
		network: [],
		read: false,
		write: false,
	});
});

describe("ids", () => {
	test.each(["a1", "word-count"])("%s is fine", (id) =>
		expect(isPluginId(id)).toBe(true)
	);
	test.each([
		"",
		"a",
		"..",
		"../up",
		"a/b",
		"a\\b",
		"Word",
		".hidden",
		"-a",
		"a-",
		"con",
		"com1",
		"a b",
		"a".repeat(51),
	])("%p is not", (id) => {
		expect(isPluginId(id)).toBe(false);
		expect(() => read({ id })).toThrow("manifest.json: id");
	});
});

describe("what is refused", () => {
	test("text that is not JSON", () => {
		expect(() => readManifest("{")).toThrow("not valid JSON");
		expect(() => readManifest("[]")).toThrow("manifest.json");
	});

	test("a permission Ground does not have", () => {
		expect(() => read({ permissions: { files: true } })).toThrow("permissions");
	});

	test("a permission that is not true or false", () => {
		expect(() => read({ permissions: { read: "yes" } })).toThrow(
			"permissions.read"
		);
	});

	test.each(["*", "localhost", "127.0.0.1", "https://example.com"])(
		"the host %s",
		(host) =>
			expect(() => read({ permissions: { network: [host] } })).toThrow(
				"permissions.network.0"
			)
	);

	test("a name that hides part of itself", () => {
		expect(() => read({ name: "Notes\u202Etxt" })).toThrow("hidden");
		expect(() => read({ name: "Notes\nRead nothing" })).toThrow("hidden");
	});

	test("two settings with one key", () => {
		const setting = { key: "goal", label: "Goal", type: "number" };
		expect(() => read({ settings: [setting, setting] })).toThrow("twice");
	});
});

test("versions in order", () => {
	expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
	expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
	expect(compareVersions("1.0.0-beta", "1.0.0")).toBeLessThan(0);
	expect(compareVersions("1.0.0-beta.10", "1.0.0-beta.2")).toBeGreaterThan(0);
	expect(compareVersions("0.2.17", "1.0.0")).toBeLessThan(0);
});

test("the example plugin has a good manifest", async () => {
	const file = await readFile(
		join(
			import.meta.dir,
			"../../../examples/plugins/page-stats/manifest.json"
		),
		"utf8"
	);
	expect(readManifest(file)).toMatchObject({
		id: "page-stats",
		permissions: { ai: false, network: [], read: true, write: false },
	});
});
