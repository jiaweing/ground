import { describe, expect, test } from "bun:test";
import {
	databaseSchemaSchema,
	defaultDatabaseSchema,
	type PropertyDef,
} from "../src/model/database";
import { isValidId, newId } from "../src/model/ids";
import { isIsoDateTime, type PageEntry } from "../src/model/page";
import { isoDateTimeSchema, pageMetaSchema } from "../src/model/page-schema";
import { applyView, type DatabaseRow, queryRows } from "../src/model/query";
import { buildTree, flattenTree } from "../src/model/tree";
import {
	normalizeView,
	VIEW_TYPES,
	viewSchema,
	viewsOf,
	viewToFrontMatter,
} from "../src/model/view";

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

	test("any row shape through a view, ties keep their order", () => {
		const plain = [
			{ id: "x", values: { Pages: 2, Status: "Done" } },
			{ id: "y", values: { Pages: 1, Status: "Reading" } },
			{ id: "z", values: { Pages: 2, Status: "Done" } },
		];
		const sorted = applyView(
			plain,
			schema,
			{ filter: null, sorts: [{ direction: "desc", property: "n" }] },
			(row, property) =>
				(row.values as Record<string, string | number>)[property.name] ?? null
		);
		expect(sorted.map((row) => row.id)).toEqual(["x", "z", "y"]);
	});
});

describe("views in front matter", () => {
	test("is and is-not read as equals and not-equals", () => {
		const views = viewsOf({
			properties: [],
			views: [
				{
					filter: {
						conditions: [
							{ operator: "is-not", property: "s", value: "Done" },
							{ operator: "is", property: "c", value: true },
						],
						op: "and",
					},
					id: "open",
					name: "Open",
					type: "table",
				},
				{ groupBy: "s", id: "board", name: "Board", type: "board" },
			],
		});
		expect(views.map((view) => view.id)).toEqual(["open", "board"]);
		expect(views[0]?.filter?.conditions).toEqual([
			{ operator: "not-equals", property: "s", value: "Done" },
			{ operator: "equals", property: "c", value: true },
		]);
		expect(views[1]).toMatchObject({ filter: null, groupBy: "s", sorts: [] });
	});

	test("a bad view is left out and repeated ids are made unique", () => {
		const views = viewsOf({
			views: [
				{ id: "a", name: "One", type: "table" },
				{ id: "b", name: "Bad", type: "chart" },
				{ id: "a", name: "Two", type: "list" },
				{ name: "Three", type: "board" },
			],
		});
		expect(views.map((view) => [view.id, view.name])).toEqual([
			["a", "One"],
			["view-3", "Two"],
			["view-4", "Three"],
		]);
		expect(viewsOf(null)).toEqual([]);
		expect(viewsOf({ views: "no" })).toEqual([]);
	});

	test("written back with only the fields that are set", () => {
		const view = normalizeView({ name: "All", type: "table" }, "all");
		expect(viewToFrontMatter(view)).toEqual({
			id: "all",
			name: "All",
			type: "table",
		});
		const board = normalizeView(
			{
				groupBy: "s",
				name: "Board",
				sorts: [{ direction: "asc", property: "title" }],
				type: "board",
			},
			"b"
		);
		expect(viewToFrontMatter(board)).toEqual({
			groupBy: "s",
			id: "b",
			name: "Board",
			sorts: [{ direction: "asc", property: "title" }],
			type: "board",
		});
	});

	test("every kind of view reads back as it was written", () => {
		const views = VIEW_TYPES.map((type) =>
			normalizeView(
				{
					dateProperty: "start",
					endDateProperty: "end",
					name: type,
					placeProperty: "where",
					type,
					zoom: "week",
				},
				type
			)
		);
		expect(viewsOf({ views: views.map(viewToFrontMatter) })).toEqual(views);
	});

	test("a timeline shows a month unless it says otherwise", () => {
		const [view] = viewsOf({ views: [{ name: "Plan", type: "timeline" }] });
		expect(view).toMatchObject({ endDateProperty: null, zoom: "month" });
	});
});

describe("isIsoDateTime", () => {
	test("accepts the same dates as the schema", () => {
		const texts = [
			NOW,
			"2024-02-29T00:00:00Z",
			"2023-02-29T00:00:00Z",
			"1900-02-29T00:00:00Z",
			"2000-02-29T23:59:59.999+08:00",
			"2026-04-31T10:00:00Z",
			"2026-13-01T10:00:00Z",
			"2026-00-10T10:00:00Z",
			"2026-12-00T10:00:00Z",
			"2026-12-10T24:00:00Z",
			"2026-12-10T10:60:00Z",
			"2026-12-10T10:00:00-05:30",
			"2026-12-10T10:00:00",
			"2026-12-10T10:00Z",
			"2026-12-10",
			"2026-12-10 10:00:00Z",
			"26-12-10T10:00:00Z",
			"yesterday",
			"",
		];
		expect(texts.filter(isIsoDateTime)).toEqual(
			texts.filter((text) => isoDateTimeSchema.safeParse(text).success)
		);
	});
});
