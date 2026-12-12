import { describe, expect, test } from "bun:test";
import { emptyNoteMeta } from "@ground/core/files/front-matter";
import { metaWithTitle, readPageFile, writePageFile } from "../src/page-file";
import { empty, p } from "./helpers";

const rewrite = (text: string): string => {
	const file = readPageFile(text);
	return writePageFile(
		{
			meta: file.frontMatter.meta,
			props: file.frontMatter.props,
			value: file.value,
		},
		{ previous: file }
	);
};

describe("readPageFile", () => {
	test("reads front matter, title, tags and body", () => {
		const file = readPageFile(
			'---\nid: n8f3k2m9q1\ntitle: "Q: next?"\ntags: [plan]\nstatus: active\n---\n# Next\n\nAbout #work and #plan.\n',
			{ stem: "Q next" }
		);
		expect(file.title).toBe("Q: next?");
		expect(file.frontMatter.meta.id).toBe("n8f3k2m9q1");
		expect(file.frontMatter.props).toEqual({
			status: "active",
			tags: ["plan"],
		});
		expect(file.tags).toEqual(["plan", "work"]);
		expect(file.value[0]).toEqual({ children: [{ text: "Next" }], type: "h1" });
	});

	test("takes the title from the file name after an outside rename", () => {
		expect(
			readPageFile('---\ntitle: "Q: next?"\n---\n', { stem: "Renamed" }).title
		).toBe("Renamed");
		expect(readPageFile("Body\n").title).toBeNull();
	});

	test("reads an empty file", () => {
		const file = readPageFile("");
		expect(file.value).toEqual([p([empty()])]);
		expect(file.frontMatter.source).toBeNull();
		expect(rewrite("")).toBe("");
	});

	test("reads a file with only front matter", () => {
		const text = "---\nid: only-front-matter\n---\n";
		const file = readPageFile(text);
		expect(file.value).toEqual([p([empty()])]);
		expect(file.frontMatter.meta.id).toBe("only-front-matter");
		expect(rewrite(text)).toBe(text);
	});

	test("keeps CRLF line endings and a byte order mark", () => {
		const text =
			"﻿---\r\nid: n8f3k2m9q1\r\nstatus: x\r\n---\r\n# A\r\n\r\n- b\r\n";
		const file = readPageFile(text);
		expect(file.bom).toBe(true);
		expect(file.lineEnding).toBe("\r\n");
		expect(file.value).toEqual(
			readPageFile(text.replaceAll("\r\n", "\n").slice(1)).value
		);
		expect(rewrite(text)).toBe(text);
	});

	test("keeps YAML that does not parse", () => {
		const text = "---\na: [unclosed\n---\nBody\n";
		const file = readPageFile(text);
		expect(file.frontMatter.valid).toBe(false);
		expect(rewrite(text)).toBe(text);
	});

	test("the blank line after front matter is not an empty paragraph", () => {
		const text = "---\nicon: x\n---\n\n- One\n";
		const file = readPageFile(text);
		expect(file.value).toHaveLength(1);
		expect(file.value[0]).toMatchObject({ listStyleType: "disc" });
		expect(rewrite(text)).toBe(text);
		expect(rewrite("---\nicon: x\n---\n- One\n")).toBe(
			"---\nicon: x\n---\n- One\n"
		);
	});

	test("a lone --- line is a divider, not front matter", () => {
		const file = readPageFile("---\nText\n");
		expect(file.frontMatter.source).toBeNull();
		expect(file.value[0]?.type).toBe("hr");
	});
});

describe("writePageFile", () => {
	test("writes a new note with its Ground keys and properties", () => {
		const text = writePageFile({
			meta: { ...emptyNoteMeta(), icon: "🚀", id: "n8f3k2m9q1" },
			props: { tags: ["work"] },
			value: [p("Hello")],
		});
		expect(text).toBe(
			"---\nid: n8f3k2m9q1\nicon: 🚀\ntags:\n  - work\n---\nHello\n"
		);
		expect(readPageFile(text).frontMatter.meta.icon).toBe("🚀");
	});

	test("writes no front matter for a note without keys", () => {
		expect(
			writePageFile({ meta: emptyNoteMeta(), props: {}, value: [p("Hi")] })
		).toBe("Hi\n");
	});

	test("edits only changed keys and keeps unknown ones", () => {
		const text =
			"---\nid: n8f3k2m9q1\n# a comment\nstatus: 'active'\nweird key: {a: 1}\n---\nBody\n";
		const file = readPageFile(text);
		const written = writePageFile(
			{
				meta: { ...file.frontMatter.meta, favorite: true },
				props: file.frontMatter.props,
				value: [p("New body")],
			},
			{ previous: file }
		);
		expect(written).toBe(
			"---\nfavorite: true\nid: n8f3k2m9q1\n# a comment\nstatus: 'active'\nweird key: {a: 1}\n---\nNew body\n"
		);
	});

	test("sets the title key only when the file name cannot hold it", () => {
		const meta = emptyNoteMeta();
		expect(metaWithTitle(meta, "Plain", "Plain").title).toBeNull();
		expect(metaWithTitle(meta, "Q: next?", "Q next").title).toBe("Q: next?");
	});

	test("a new id survives a round trip", () => {
		const text = writePageFile({
			meta: { ...emptyNoteMeta(), id: "abcd1234" },
			props: {},
			value: [p([empty()])],
		});
		expect(text).toBe("---\nid: abcd1234\n---\n");
		expect(readPageFile(text).frontMatter.meta.id).toBe("abcd1234");
	});
});
