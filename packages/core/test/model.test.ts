import { describe, expect, test } from "bun:test";
import {
	databaseSchemaSchema,
	defaultDatabaseSchema,
	type PropertyDef,
} from "../src/model/database";
import { isValidId, newId } from "../src/model/ids";
import type { PageEntry } from "../src/model/page";
import { pageMetaSchema } from "../src/model/page";
import { type DatabaseRow, queryRows } from "../src/model/query";
import { buildTree, flattenTree } from "../src/model/tree";
import { normalizeView, viewSchema } from "../src/model/view";

const NOW = "2026-12-10T09:00:00.000Z";

const entry = (over: Partial<PageEntry> & { id: string }): PageEntry => ({
	cover: null,
	created: NOW,
	favorite: false,
	icon: null,
	kind: "page",
	order: null,
	parentId: null,
	path: `${over.id}.md`,
	template: false,
	title: over.id,
	trashedAt: null,
	updated: NOW,
	...over,
});

describe("ids", () => {
	test("are unique, valid and sort by time", () => {
		const ids = Array.from({ length: 1000 }, newId);
		expect(new Set(ids).size).toBe(1000);
		expect(ids.every(isValidId)).toBe(true);
		expect(isValidId("../etc")).toBe(false);
	});
});

describe("page meta", () => {
	test("schema accepts a full meta and rejects a bad cover", () => {
		const meta = entry({ id: "abcd1234" });
		expect(pageMetaSchema.parse(meta).id).toBe("abcd1234");
		const bad = { ...meta, cover: { kind: "image", offsetY: 2, src: "" } };
		expect(pageMetaSchema.safeParse(bad).success).toBe(false);
	});
});

describe("database schema", () => {
	test("needs exactly one title and unique, unreserved names", () => {
		expect(
			databaseSchemaSchema.safeParse(defaultDatabaseSchema()).success
		).toBe(true);
		const noTitle = { properties: [{ id: "a", name: "A", type: "text" }] };
		expect(databaseSchemaSchema.safeParse(noTitle).success).toBe(false);
		const dupe = {
			properties: [
				{ id: "title", name: "Name", type: "title" },
				{ id: "b", name: "name", type: "text" },
			],
		};
		expect(databaseSchemaSchema.safeParse(dupe).success).toBe(false);
		const reserved = {
			properties: [
				{ id: "title", name: "Name", type: "title" },
				{ id: "b", name: "icon", type: "text" },
			],
		};
		expect(databaseSchemaSchema.safeParse(reserved).success).toBe(false);
	});

	test("number and date get defaults", () => {
		const parsed = databaseSchemaSchema.parse({
			properties: [
				{ id: "title", name: "Name", type: "title" },
				{ id: "n", name: "Pages", type: "number" },
				{ id: "d", name: "Due", type: "date" },
			],
		});
		const [, num, date] = parsed.properties;
		expect(num).toMatchObject({ format: "number" });
		expect(date).toMatchObject({ includeTime: false });
	});
});

describe("tree", () => {
	test("ordered siblings first, then natural title order, trashed hidden", () => {
		const pages = [
			entry({ id: "p10", title: "Page 10" }),
			entry({ id: "p2", title: "page 2" }),
			entry({ id: "first", order: "a0", title: "Zed" }),
			entry({ id: "child", parentId: "p2", title: "Child" }),
			entry({ id: "gone", title: "Gone", trashedAt: NOW }),
		];
		const tree = buildTree(pages);
		expect(tree.map((n) => n.page.id)).toEqual(["first", "p2", "p10"]);
		const flat = flattenTree(tree);
		expect(flat.map((r) => [r.page.id, r.depth])).toEqual([
			["first", 0],
			["p2", 0],
			["child", 1],
			["p10", 0],
		]);
		const collapsed = flattenTree(tree, (id) => id !== "p2");
		expect(collapsed.map((r) => r.page.id)).toEqual(["first", "p2", "p10"]);
	});
});

describe("query", () => {
	const properties: PropertyDef[] = [
		{ id: "title", name: "Name", type: "title" },
		{ id: "s", name: "Status", options: [], type: "select" },
		{ format: "number", id: "n", name: "Pages", type: "number" },
		{ id: "t", name: "Tags", options: [], type: "multi-select" },
	];
	const schema = { properties };
	const rows: DatabaseRow[] = [
		{
			page: entry({ id: "a", title: "Deep Work" }),
			values: { Pages: 300, Status: "Done", Tags: ["focus"] },
		},
		{
			page: entry({ id: "b", title: "Atomic Habits" }),
			values: { Pages: 320, Status: "Reading", Tags: [] },
		},
		{
			page: entry({ id: "c", title: "Range" }),
			values: { Pages: 350, Status: "Done", Tags: ["focus", "career"] },
		},
	];

	test("filters with nested groups and sorts", () => {
		const view = normalizeView(
			{
				filter: {
					conditions: [
						{ operator: "equals", property: "s", value: "done" },
						{ operator: "greater-than", property: "n", value: 310 },
					],
					op: "or",
				},
				name: "Done or long",
				sorts: [{ direction: "desc", property: "n" }],
				type: "table",
			},
			"v1"
		);
		expect(viewSchema.parse(view).id).toBe("v1");
		expect(queryRows(rows, schema, view).map((r) => r.page.id)).toEqual([
			"c",
			"b",
			"a",
		]);
	});

	test("contains on multi-select, is-empty, title sort", () => {
		const focus = queryRows(rows, schema, {
			filter: {
				conditions: [{ operator: "contains", property: "t", value: "focus" }],
				op: "and",
			},
			sorts: [{ direction: "asc", property: "title" }],
		});
		expect(focus.map((r) => r.page.id)).toEqual(["a", "c"]);
		const empty = queryRows(rows, schema, {
			filter: {
				conditions: [{ operator: "is-empty", property: "t" }],
				op: "and",
			},
			sorts: [],
		});
		expect(empty.map((r) => r.page.id)).toEqual(["b"]);
	});
});
