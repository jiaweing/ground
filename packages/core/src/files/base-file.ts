import { stringify } from "yaml";
import type { DatabaseSchema, PropertyDef } from "../model/database";
import { normalizeView, type View, type ViewType } from "../model/view";
import { childrenDirOf, OWN_BASE } from "./paths";

/**
 * The `.base` file beside a database note (docs/format.md, `.base` file), so
 * Obsidian Bases shows the same rows. Derived output: Ground writes it and
 * never reads it back.
 */

/** The Bases layout closest to each view; the rest are plain tables there. */
const LAYOUT: Partial<Record<ViewType, string>> = {
	gallery: "cards",
	list: "list",
};

const keyOf = (property: PropertyDef): string =>
	property.type === "title" ? "file.name" : `note.${property.name}`;

const baseView = (schema: DatabaseSchema, view: View) => {
	const byId = new Map(schema.properties.map((p) => [p.id, p]));
	const chosen =
		view.properties.length > 0
			? view.properties.flatMap((id) => byId.get(id) ?? [])
			: schema.properties;
	const sort = view.sorts.flatMap(({ direction, property }) => {
		const by = byId.get(property);
		return by
			? [{ direction: direction.toUpperCase(), property: keyOf(by) }]
			: [];
	});
	const group = view.type === "board" ? byId.get(view.groupBy ?? "") : null;
	return {
		name: view.name,
		order: [
			"file.name",
			...chosen.filter((p) => p.type !== "title").map(keyOf),
		],
		type: LAYOUT[view.type] ?? "table",
		...(group ? { groupBy: { direction: "ASC", property: keyOf(group) } } : {}),
		...(sort.length > 0 ? { sort } : {}),
	};
};

/** The text of the `.base` file for the database note at `notePath`. */
export const baseFileText = (
	notePath: string,
	schema: DatabaseSchema,
	views: readonly View[]
): string => {
	const shown =
		views.length > 0
			? views
			: [normalizeView({ name: "All", type: "table" }, "all")];
	const names = schema.properties
		.filter((p) => p.type !== "title")
		.map((p) => [keyOf(p), { displayName: p.name }]);
	const folder = JSON.stringify(childrenDirOf(notePath));
	const base = {
		filters: { and: [`file.folder == ${folder}`, 'file.ext == "md"'] },
		...(names.length > 0 ? { properties: Object.fromEntries(names) } : {}),
		views: shown.map((view) => baseView(schema, view)),
	};
	const note = "from the database note beside it. Changes made here are lost.";
	return `${OWN_BASE} ${note}\n${stringify(base, { lineWidth: 0 })}`;
};
