import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, type Zippable, zipSync } from "fflate";
import { readPackage } from "../src/lib/plugins/package-files";
import { fromFolder, readZip, repoFrom } from "../src/lib/plugins/sources";

const EXAMPLE = join(import.meta.dir, "../../../examples/plugins/page-stats");
const MANIFEST = JSON.stringify({
	id: "one-two",
	name: "One two",
	version: "1.0.0",
});
const FILES = { "main.js": strToU8("1"), "manifest.json": strToU8(MANIFEST) };
const zip = (files: Zippable) => zipSync(files);

/** Puts other bytes in place of ones that are in a zip, in both places a name or size is. */
const patch = (bytes: Uint8Array, from: Uint8Array, to: Uint8Array) => {
	const next = Buffer.from(bytes);
	let at = next.indexOf(from);
	while (at >= 0) {
		next.set(to, at);
		at = next.indexOf(from, at + to.length);
	}
	return new Uint8Array(next);
};

describe("a zip", () => {
	test("with the files at the top", () => {
		const files = readZip(zip({ ...FILES, "styles.css": strToU8("p {}") }));
		expect(new TextDecoder().decode(files.manifest)).toBe(MANIFEST);
		expect(files.styles).toHaveLength(4);
	});

	test("with the files in one folder", () => {
		const files = readZip(zip({ "one-two": FILES }));
		expect(files.main).toHaveLength(1);
		expect(files.styles).toBeNull();
	});

	test.each([
		"../main.js",
		"one/../../main.js",
		"/main.js",
		"..\\main.js",
		"C:/main.js",
		"one/..",
	])("with %p is refused", (name) => {
		expect(() => readZip(zip({ ...FILES, [name]: strToU8("1") }))).toThrow(
			"leave its folder"
		);
	});

	test("reads nothing but the three files of a plugin", () => {
		const files = readZip(
			zip({
				...FILES,
				"node_modules/a.js": strToU8("1"),
				"other.js": strToU8("2"),
			})
		);
		expect(Object.keys(files).sort()).toEqual(["main", "manifest", "styles"]);
	});

	test("with a file twice is refused", () => {
		const twice = patch(
			zip({ ...FILES, "nain.js": strToU8("2") }),
			strToU8("nain.js"),
			strToU8("main.js")
		);
		expect(() => readZip(twice)).toThrow("same file twice");
	});

	test("with two plugins is refused", () => {
		expect(() => readZip(zip({ one: FILES, two: FILES }))).toThrow(
			"more than one plugin"
		);
	});

	test("without a manifest or a main.js is refused", () => {
		expect(() => readZip(zip({ "main.js": strToU8("1") }))).toThrow(
			"no manifest.json"
		);
		expect(() => readZip(zip({ "manifest.json": strToU8(MANIFEST) }))).toThrow(
			"no main.js"
		);
	});

	test("with a file that unpacks to too much is refused", () => {
		const bomb = zip({ ...FILES, "main.js": new Uint8Array(6 * 1024 * 1024) });
		expect(bomb.byteLength).toBeLessThan(100_000);
		expect(() => readZip(bomb)).toThrow("main.js is larger than");
	});

	describe("that gives a smaller size than a file has", () => {
		const liar = (real: number, told: number) => {
			const size = (bytes: number) => {
				const four = new Uint8Array(4);
				new DataView(four.buffer).setUint32(0, bytes, true);
				return four;
			};
			return patch(
				zip({ ...FILES, "main.js": new Uint8Array(real) }),
				size(real),
				size(told)
			);
		};

		test("is refused when it is packed larger than that", () => {
			expect(() => readZip(liar(6 * 1024 * 1024, 10))).toThrow("wrong size");
		});

		test("never unpacks to more", () => {
			const unpacked = () => {
				try {
					return readZip(liar(200 * 1024, 10)).main.byteLength;
				} catch {
					return 0;
				}
			};
			expect(unpacked()).toBeLessThanOrEqual(10);
		});
	});

	test("with too many files is refused", () => {
		const many = Object.fromEntries(
			Array.from({ length: 2001 }, (_, index) => [
				`${index}.txt`,
				new Uint8Array(0),
			])
		);
		expect(() => readZip(zip(many))).toThrow("too many files");
	});
});

describe("a folder", () => {
	const fileAt = (path: string, text: string) => {
		const file = new File([text], path.split("/").at(-1) ?? "");
		Object.defineProperty(file, "webkitRelativePath", { value: path });
		return file;
	};

	test("gives the files at its top and no others", async () => {
		const pack = await fromFolder([
			fileAt("one/node_modules/main.js", "deep"),
			fileAt("one/manifest.json", MANIFEST),
			fileAt("one/main.js", "top"),
			fileAt("one/node_modules/manifest.json", "{}"),
		]);
		expect(pack.main).toBe("top");
		expect(pack.manifest.id).toBe("one-two");
	});

	test("without a plugin is refused", async () => {
		await expect(fromFolder([fileAt("one/a.md", "")])).rejects.toThrow(
			"no manifest.json"
		);
	});
});

describe("a repo", () => {
	test.each([
		["jiaweing/ground", "jiaweing/ground"],
		[" jiaweing/ground ", "jiaweing/ground"],
		["https://github.com/jiaweing/ground", "jiaweing/ground"],
		["https://github.com/jiaweing/ground/", "jiaweing/ground"],
		["https://github.com/jiaweing/ground.git", "jiaweing/ground"],
		["github.com/jiaweing/ground", "jiaweing/ground"],
		["https://www.github.com/jiaweing/ground", "jiaweing/ground"],
		["https://github.com/jiaweing/ground/releases", "jiaweing/ground"],
		[
			"https://github.com/jiaweing/ground/releases/tag/v1.0.0",
			"jiaweing/ground",
		],
		["a/b.js", "a/b.js"],
	])("%p is %p", (typed, repo) => expect(repoFrom(typed)).toBe(repo));

	test.each([
		"",
		"ground",
		"jiaweing/..",
		"../ground",
		"a/b/c",
		"a/b?c",
		"a/b#c",
		"a/b%2fc",
		"a/b/releases",
		"github.com/a",
		"github.com/a/b/issues",
		"github.com/a/b/releases?q=1",
		"https://evil.example/a/b",
		"https://github.com.evil.example/a/b",
		"http://github.com/a/b",
	])("%p is not one", (typed) => expect(repoFrom(typed)).toBeNull());
});

describe("the hash", () => {
	const files = {
		main: strToU8("1"),
		manifest: strToU8(MANIFEST),
		styles: null,
	};

	test("changes with each file", async () => {
		const hashes = await Promise.all(
			[
				files,
				{ ...files, main: strToU8("2") },
				{ ...files, manifest: strToU8(`${MANIFEST} `) },
				{ ...files, styles: strToU8("") },
				{ ...files, styles: strToU8("p {}") },
			].map(async (each) => (await readPackage(each)).hash)
		);
		expect(new Set(hashes).size).toBe(hashes.length);
	});

	test("is the same for the same files", async () => {
		const [one, two] = await Promise.all([
			readPackage(files),
			readPackage({ ...files, main: strToU8("1") }),
		]);
		expect(one.hash).toBe(two.hash);
	});
});

test("a file that is too large or not text is refused", async () => {
	const files = { main: strToU8("1"), manifest: strToU8(MANIFEST) };
	await expect(
		readPackage({ ...files, styles: new Uint8Array(512 * 1024 + 1) })
	).rejects.toThrow("styles.css is larger than 512 KB");
	await expect(
		readPackage({ ...files, main: new Uint8Array([0xff]), styles: null })
	).rejects.toThrow("main.js is not text");
});

test("the example is a plugin that only reads pages", async () => {
	const at = (name: string) =>
		new Uint8Array(readFileSync(join(EXAMPLE, name)));
	const { manifest } = await readPackage({
		main: at("main.js"),
		manifest: at("manifest.json"),
		styles: at("styles.css"),
	});
	expect(manifest.id).toBe("page-stats");
	expect(manifest.permissions).toEqual({
		ai: false,
		network: [],
		read: true,
		write: false,
	});
});
