import type {
	DatabaseSchema,
	PropertyDef,
	SelectOption,
} from "@ground/core/model/database";
import { newId } from "@ground/core/model/ids";
import type { View, ViewType } from "@ground/core/model/view";
import { canGroupBy } from "@/lib/database-values";
import { placePropertyOf } from "@/lib/places";
import { datePropertyOf } from "@/lib/view-dates";

/**
 * What a view needs before it can show anything: a board a status, a calendar
 * a date, a timeline a start and an end, a map a place. A new view takes the
 * properties that are there and adds the ones that are missing, so every kind
 * of view works on every database.
 */
export interface ViewSetup {
	/** New properties for the database. */
	added: PropertyDef[];
	/** What the view goes by. */
	patch: Partial<View>;
}

/** The property a board groups by: its own, else the first status or select. */
export const groupPropertyOf = (
	schema: DatabaseSchema,
	view: Pick<View, "groupBy">
): PropertyDef | null => {
	const own = schema.properties.find((p) => p.id === view.groupBy);
	if (own && canGroupBy(own)) {
		return own;
	}
	return (
		schema.properties.find((p) => p.type === "status") ??
		schema.properties.find(canGroupBy) ??
		null
	);
};

/** "Date", then "Date 2" when the database has a "Date" of another kind. */
const freeName = (properties: readonly PropertyDef[], base: string): string => {
	const taken = new Set(properties.map((p) => p.name.toLowerCase()));
	let name = base;
	for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
		name = `${base} ${n}`;
	}
	return name;
};

const STEPS: Pick<SelectOption, "color" | "name">[] = [
	{ color: "gray", name: "Not started" },
	{ color: "blue", name: "In progress" },
	{ color: "green", name: "Done" },
];
const GROUPS = ["todo", "in-progress", "done"] as const;

const statusProperty = (name: string): PropertyDef => ({
	id: newId(),
	name,
	options: STEPS.map((step, at) => ({
		...step,
		group: GROUPS[at] ?? "todo",
		id: newId(),
	})),
	type: "status",
});

/** Names that say "this is when it is over". */
const ENDS = /\b(?:end|ends|due|until|deadline|finish|finished|return|to)\b/i;

/** The date that looks like an end, for a timeline that starts on `start`. */
const likelyEnd = (
	properties: readonly PropertyDef[],
	start: PropertyDef
): PropertyDef | null =>
	properties.find(
		(p) => p.type === "date" && p.id !== start.id && ENDS.test(p.name)
	) ?? null;

export const setUpView = (
	schema: DatabaseSchema,
	type: ViewType,
	view: Pick<
		View,
		"dateProperty" | "endDateProperty" | "groupBy" | "placeProperty"
	>
): ViewSetup => {
	const added: PropertyDef[] = [];
	const { properties } = schema;
	const add = (property: PropertyDef): PropertyDef => {
		added.push(property);
		return property;
	};
	const date = (name: string): PropertyDef =>
		add({
			id: newId(),
			includeTime: false,
			name: freeName([...properties, ...added], name),
			type: "date",
		});
	if (type === "board") {
		const group =
			groupPropertyOf(schema, view) ??
			add(statusProperty(freeName(properties, "Status")));
		return { added, patch: { groupBy: group.id } };
	}
	if (type === "calendar") {
		const day = datePropertyOf(properties, view.dateProperty) ?? date("Date");
		return { added, patch: { dateProperty: day.id } };
	}
	if (type === "timeline") {
		const start =
			datePropertyOf(properties, view.dateProperty) ?? date("Start date");
		const end =
			properties.find(
				(p) =>
					p.id === view.endDateProperty &&
					p.type === "date" &&
					p.id !== start.id
			) ??
			likelyEnd(properties, start) ??
			date("End date");
		return {
			added,
			patch: { dateProperty: start.id, endDateProperty: end.id },
		};
	}
	if (type === "map") {
		const place =
			placePropertyOf(properties, view.placeProperty) ??
			add({
				id: newId(),
				name: freeName(properties, "Place"),
				type: "place",
			});
		return { added, patch: { placeProperty: place.id } };
	}
	return { added, patch: {} };
};
