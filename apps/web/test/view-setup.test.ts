import { describe, expect, test } from "bun:test";
import {
	type DatabaseSchema,
	databaseSchemaSchema,
	type PropertyDef,
} from "@ground/core/model/database";
import { VIEW_TYPES } from "@ground/core/model/view";
import { setUpView } from "../src/lib/view-setup";

const TITLE: PropertyDef = { id: "title", name: "Name", type: "title" };
const date = (id: string, name: string): PropertyDef => ({
	id,
	includeTime: false,
	name,
	type: "date",
});
const schemaOf = (...properties: PropertyDef[]): DatabaseSchema => ({
	properties: [TITLE, ...properties],
});
const NOTHING = {
	dateProperty: null,
	endDateProperty: null,
	groupBy: null,
	placeProperty: null,
};

describe("setUpView", () => {
	test("every kind of view works on a database with only titles", () => {
		const added = VIEW_TYPES.map((type) => {
			const setup = setUpView(schemaOf(), type, NOTHING);
			const properties = [TITLE, ...setup.added];
			expect(databaseSchemaSchema.safeParse({ properties }).success).toBe(true);
			const ids = new Set(setup.added.map((property) => property.id));
			expect(Object.values(setup.patch).every((id) => ids.has(String(id)))).toBe(
				true
			);
			return [type, setup.added.map((property) => property.name)];
		});
		expect(Object.fromEntries(added)).toEqual({
			board: ["Status"],
			calendar: ["Date"],
			gallery: [],
			list: [],
			map: ["Place"],
			table: [],
			timeline: ["Start date", "End date"],
		});
	});

	test("properties that are there are used", () => {
		const schema = schemaOf(date("a", "Created"), date("b", "Due"));
		expect(setUpView(schema, "timeline", NOTHING)).toEqual({
			added: [],
			patch: { dateProperty: "a", endDateProperty: "b" },
		});
		expect(
			setUpView(schema, "calendar", { ...NOTHING, dateProperty: "b" })
		).toEqual({ added: [], patch: { dateProperty: "b" } });
	});

	test("a date that is no end is not taken for one", () => {
		const schema = schemaOf(date("a", "Start"), date("b", "Edited"));
		const { added, patch } = setUpView(schema, "timeline", NOTHING);
		expect(added.map((property) => property.name)).toEqual(["End date"]);
		expect(patch.dateProperty).toBe("a");
	});

	test("a new property does not take a name that is in use", () => {
		const schema = schemaOf({ id: "p", name: "place", type: "text" });
		const { added } = setUpView(schema, "map", NOTHING);
		expect(added.map((property) => property.name)).toEqual(["Place 2"]);
	});
});
