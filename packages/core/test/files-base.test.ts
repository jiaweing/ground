import { describe, expect, test } from "bun:test";
import { parse } from "yaml";
import { baseFileText } from "../src/files/base-file";
import { OWN_BASE } from "../src/files/paths";
import type { DatabaseSchema } from "../src/model/database";
import { normalizeView } from "../src/model/view";

const schema: DatabaseSchema = {
	properties: [
		{ id: "title", name: "Name", type: "title" },
		{
			id: "s",
			name: "Status",
			options: [{ color: "green", id: "done", name: "Done" }],
			type: "select",
		},
		{ format: "number", id: "p", name: "Page count", type: "number" },
	],
};

describe("the .base file", () => {
	test("one view per Ground view, with columns, sorts and board groups", () => {
		const text = baseFileText("Books/Reading list.md", schema, [
			normalizeView(
				{
					name: "All",
					properties: ["p", "gone"],
					sorts: [
						{ direction: "desc", property: "p" },
						{ direction: "asc", property: "gone" },
					],
					type: "table",
				},
				"a"
			),
			normalizeView({ groupBy: "s", name: "Board", type: "board" }, "b"),
			normalizeView({ name: "Covers", type: "gallery" }, "c"),
			normalizeView({ name: "Trip", type: "timeline" }, "d"),
		]);
		expect(text.startsWith(OWN_BASE)).toBe(true);
		expect(parse(text)).toEqual({
			filters: {
				and: ['file.folder == "Books/Reading list"', 'file.ext == "md"'],
			},
			properties: {
				"note.Page count": { displayName: "Page count" },
				"note.Status": { displayName: "Status" },
			},
			views: [
				{
					name: "All",
					order: ["file.name", "note.Page count"],
					sort: [{ direction: "DESC", property: "note.Page count" }],
					type: "table",
				},
				{
					groupBy: { direction: "ASC", property: "note.Status" },
					name: "Board",
					order: ["file.name", "note.Status", "note.Page count"],
					type: "table",
				},
				{
					name: "Covers",
					order: ["file.name", "note.Status", "note.Page count"],
					type: "cards",
				},
				{
					name: "Trip",
					order: ["file.name", "note.Status", "note.Page count"],
					type: "table",
				},
			],
		});
	});

	test("a database without views gets one table", () => {
		const base = parse(
			baseFileText(
				"Tasks.md",
				{ properties: schema.properties.slice(0, 1) },
				[]
			)
		);
		expect(base).toEqual({
			filters: { and: ['file.folder == "Tasks"', 'file.ext == "md"'] },
			views: [{ name: "All", order: ["file.name"], type: "table" }],
		});
	});
});
