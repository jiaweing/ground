import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { valueToMarkdown } from "../src/markdown";
import { type PageFile, readPageFile, writePageFile } from "../src/page-file";

const VAULT = join(import.meta.dir, "fixtures", "vault");
const WORD = /[\p{L}\p{N}]+/gu;

/** Notes Ground writes exactly as they are: reading then writing changes nothing. */
const CANONICAL = new Set([
	"Empty.md",
	"Front matter only.md",
	"Project plan.md",
	"Projects/Launch plan.md",
]);

const notes = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			return notes(path);
		}
		return entry.name.endsWith(".md") ? [path] : [];
	});

const childPages = (path: string): Set<string> => {
	const dir = path.slice(0, -".md".length);
	try {
		return new Set(
			readdirSync(dir)
				.filter((name) => name.endsWith(".md"))
				.map((name) => name.slice(0, -".md".length))
		);
	} catch {
		return new Set();
	}
};

const read = (path: string): { file: PageFile; text: string } => {
	const text = readFileSync(path, "utf8");
	const children = childPages(path);
	const stem = path.slice(path.lastIndexOf("/") + 1, -".md".length);
	return {
		file: readPageFile(text, {
			isChildPage: (title) => children.has(title),
			stem,
		}),
		text,
	};
};

const rewrite = (file: PageFile): string =>
	writePageFile(
		{
			meta: file.frontMatter.meta,
			props: file.frontMatter.props,
			value: file.value,
		},
		{ previous: file }
	);

const words = (text: string): string[] =>
	[...new Set(text.match(WORD) ?? [])].sort();

const files = notes(VAULT).map((path) => ({
	name: relative(VAULT, path).replaceAll("\\", "/"),
	path: path.replaceAll("\\", "/"),
}));

describe("fixture vault", () => {
	test("has every fixture", () => {
		expect(files.map((file) => file.name).sort()).toEqual([
			"Empty.md",
			"Front matter only.md",
			"Obsidian import.md",
			"Project plan.md",
			"Projects/Launch plan.md",
		]);
	});

	for (const { name, path } of files) {
		test(`${name} reads back to the same value`, () => {
			const { file } = read(path);
			const children = childPages(path);
			const again = readPageFile(rewrite(file), {
				isChildPage: (title) => children.has(title),
			});
			expect(again.value).toEqual(file.value);
			expect(valueToMarkdown(again.value)).toBe(valueToMarkdown(file.value));
			expect(again.frontMatter.meta).toEqual(file.frontMatter.meta);
			expect(again.frontMatter.props).toEqual(file.frontMatter.props);
		});

		test(`${name} keeps every word`, () => {
			const { file, text } = read(path);
			expect(words(rewrite(file))).toEqual(words(text));
		});

		if (CANONICAL.has(name)) {
			test(`${name} is written back unchanged`, () => {
				const { file, text } = read(path);
				expect(rewrite(file)).toBe(text);
			});
		}
	}
});

describe("fixture content", () => {
	test("Project plan reads its front matter and blocks", () => {
		const { file } = read(join(VAULT, "Project plan.md").replaceAll("\\", "/"));
		expect(file.title).toBe("Project: plan");
		expect(file.frontMatter.meta).toMatchObject({
			cover: { kind: "image", offsetY: 0.5, src: "attachments/cover.png" },
			icon: "🚀",
			id: "n8f3k2m9q1",
		});
		expect(file.frontMatter.props).toEqual({
			status: "active",
			tags: ["work", "planning"],
		});
		expect(file.tags).toEqual(["work", "planning", "planning/q4"]);
		const types = new Set(file.value.map((block) => block.type));
		for (const type of [
			"h1",
			"h2",
			"p",
			"callout",
			"toggle",
			"blockquote",
			"hr",
			"code_block",
			"equation",
			"table",
			"img",
			"file",
		]) {
			expect(types.has(type)).toBe(true);
		}
	});

	test("Obsidian import keeps unknown front matter and reads its syntax", () => {
		const { file } = read(
			join(VAULT, "Obsidian import.md").replaceAll("\\", "/")
		);
		expect(file.frontMatter.props).toEqual({
			aliases: ["Import", "Imported note"],
			custom: { nested: [1, 2] },
			rating: 4,
			tags: "research, #reading",
		});
		expect(file.tags).toEqual(["research", "reading"]);
		expect(file.value[0]).toEqual({
			children: [{ text: "Imported Title" }],
			type: "h1",
		});
		const toggle = file.value.find((block) => block.type === "toggle");
		expect(toggle).toMatchObject({ expanded: true, variant: "info" });
	});

	test("Launch plan reads callouts in lists and restarted numbering", () => {
		const { file } = read(
			join(VAULT, "Projects", "Launch plan.md").replaceAll("\\", "/")
		);
		expect(file.value).toContainEqual(
			expect.objectContaining({
				indent: 2,
				type: "callout",
				variant: "warning",
			})
		);
		expect(file.value).toContainEqual(
			expect.objectContaining({ listRestart: 1, listStyleType: "decimal" })
		);
	});
});
