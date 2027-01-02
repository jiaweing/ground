import { describe, expect, test } from "bun:test";
import { applyUpdate, encodeStateAsUpdate } from "yjs";
import type { PageValue } from "../src/model/content";
import { defaultDatabaseSchema } from "../src/model/database";
import { normalizeView } from "../src/model/view";
import { readValue, replaceValue, sameValue } from "../src/yjs/content";
import {
	readSchema,
	readViews,
	writeSchema,
	writeViews,
} from "../src/yjs/database";
import {
	createPageDoc,
	getContent,
	readMeta,
	readProps,
	replaceProps,
	writeMeta,
	writeProps,
} from "../src/yjs/layout";

const p = (text: string): PageValue[number] => ({
	children: [{ text }],
	type: "p",
});

const NOW = "2026-12-10T09:00:00.000Z";

describe("page doc layout", () => {
	test("meta round trips and validates", () => {
		const doc = createPageDoc("page0001");
		expect(readMeta(doc)).toBeNull();
		writeMeta(
			doc,
			{
				cover: { color: "blue", kind: "color" },
				created: NOW,
				favorite: false,
				icon: null,
				id: "page0001",
				kind: "page",
				order: null,
				parentId: null,
				template: false,
				title: "Hello",
				trashedAt: null,
				updated: NOW,
			},
			"local"
		);
		expect(readMeta(doc)?.cover).toEqual({ color: "blue", kind: "color" });
		expect(doc.guid).toBe("page0001");
	});

	test("props set, unset and replace", () => {
		const doc = createPageDoc("page0002");
		writeProps(doc, { Status: "Done", tags: ["a", "b"] }, "local");
		writeProps(doc, { Pages: 3 }, "local", ["Status"]);
		expect(readProps(doc)).toEqual({ Pages: 3, tags: ["a", "b"] });
		replaceProps(doc, { aliases: ["x"] }, "local");
		expect(readProps(doc)).toEqual({ aliases: ["x"] });
	});

	test("content is the Plate value in a Y.XmlText named content", () => {
		const doc = createPageDoc("page0003");
		expect(readValue(doc)).toEqual([]);
		const value = [
			{ children: [{ text: "Title" }], type: "h1" },
			p("One"),
			{ children: [{ bold: true, text: "bold" }, { text: " two" }], type: "p" },
		];
		expect(replaceValue(doc, value, "local")).toBe(true);
		expect(readValue(doc)).toEqual(value);
		expect(getContent(doc).length).toBe(3);
		expect(replaceValue(doc, value, "local")).toBe(false);
		const reordered = [
			{ children: [{ text: "Title" }], type: "h1" },
			...value.slice(1),
		];
		expect(replaceValue(doc, reordered, "local")).toBe(false);
	});

	test("block diff keeps untouched blocks so concurrent edits merge", () => {
		const a = createPageDoc("page0004");
		replaceValue(a, [p("one"), p("two"), p("three")], "local");
		const b = createPageDoc("page0004");
		applyUpdate(b, encodeStateAsUpdate(a));

		// a rewrites block 3 through a full-value replace; b edits block 1 in place.
		replaceValue(a, [p("one"), p("two"), p("THREE"), p("four")], "file");
		const firstBlock = getContent(b).toDelta()[0].insert;
		firstBlock.insert(3, "!");

		applyUpdate(a, encodeStateAsUpdate(b));
		applyUpdate(b, encodeStateAsUpdate(a));
		const expected = [p("one!"), p("two"), p("THREE"), p("four")];
		expect(readValue(a)).toEqual(expected);
		expect(readValue(b)).toEqual(expected);
	});

	test("edits of different words of one paragraph merge", () => {
		const a = createPageDoc("page0006");
		replaceValue(a, [p("Meet Ana at noon in the park")], "local");
		const b = createPageDoc("page0006");
		applyUpdate(b, encodeStateAsUpdate(a));

		replaceValue(a, [p("Meet Ana and Ben at noon in the park")], "file");
		replaceValue(b, [p("Meet Ana at noon in the big park \u{1F333}")], "file");

		applyUpdate(a, encodeStateAsUpdate(b));
		applyUpdate(b, encodeStateAsUpdate(a));
		const expected = [p("Meet Ana and Ben at noon in the big park \u{1F333}")];
		expect(readValue(a)).toEqual(expected);
		expect(readValue(b)).toEqual(expected);
	});

	test("a block changes its type, marks and links in place", () => {
		const doc = createPageDoc("page0007");
		const pad = { text: "" };
		const link = (url: string) => ({
			children: [{ text: "the plan" }],
			type: "a",
			url,
		});
		const first: PageValue = [
			p("Plan the trip"),
			{ children: [pad, link("a.md"), pad], type: "p" },
		];
		replaceValue(doc, first, "local");
		// The editor pads links with empty text, which Yjs leaves out: still the same page.
		expect(replaceValue(doc, first, "local")).toBe(false);
		expect(sameValue(readValue(doc), first)).toBe(true);
		const block = getContent(doc).toDelta()[0].insert;
		const next: PageValue = [
			{
				children: [
					{ text: "Plan " },
					{ bold: true, text: "the" },
					{ text: " trip" },
				],
				type: "h2",
			},
			{ children: [link("b.md")], type: "p" },
		];
		expect(replaceValue(doc, next, "local")).toBe(true);
		expect(readValue(doc)).toEqual(next);
		expect(getContent(doc).toDelta()[0].insert).toBe(block);
	});

	test("inserting in the middle of a long page touches one block", () => {
		const doc = createPageDoc("page0005");
		const blocks = Array.from({ length: 2000 }, (_, i) => p(`line ${i}`));
		replaceValue(doc, blocks, "local");
		let updates = 0;
		doc.on("update", () => {
			updates += 1;
		});
		const next = [...blocks.slice(0, 1000), p("new"), ...blocks.slice(1000)];
		replaceValue(doc, next, "local");
		expect(updates).toBe(1);
		expect(readValue(doc)[1000]).toEqual(p("new"));
		expect(readValue(doc).length).toBe(2001);
	});
});

describe("database doc layout", () => {
	test("schema and views keep order and merge per item", () => {
		const doc = createPageDoc("db000001");
		const schema = defaultDatabaseSchema();
		schema.properties.push({
			id: "s",
			name: "Status",
			options: [{ color: "green", id: "o1", name: "Done" }],
			type: "select",
		});
		writeSchema(doc, schema, "local");
		writeViews(
			doc,
			[
				normalizeView({ name: "Table", type: "table" }, "v1"),
				normalizeView({ groupBy: "s", name: "Board", type: "board" }, "v2"),
			],
			"local"
		);
		expect(readSchema(doc)).toEqual(schema);
		expect(readViews(doc).map((v) => v.id)).toEqual(["v1", "v2"]);

		const peer = createPageDoc("db000001");
		applyUpdate(peer, encodeStateAsUpdate(doc));
		writeViews(doc, [...readViews(doc)].reverse(), "local");
		writeSchema(
			peer,
			{
				properties: [
					...readSchema(peer).properties,
					{ id: "c", name: "Read", type: "checkbox" },
				],
			},
			"local"
		);
		applyUpdate(doc, encodeStateAsUpdate(peer));
		applyUpdate(peer, encodeStateAsUpdate(doc));
		expect(readViews(peer).map((v) => v.id)).toEqual(["v2", "v1"]);
		expect(readSchema(doc).properties.map((x) => x.id)).toEqual([
			"title",
			"s",
			"c",
		]);
	});
});
