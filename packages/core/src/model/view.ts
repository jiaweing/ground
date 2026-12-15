import { z } from "zod";
import { propertyValueSchema } from "./database";

export const VIEW_TYPES = ["table", "board", "list", "calendar"] as const;
export const viewTypeSchema = z.enum(VIEW_TYPES);
export type ViewType = z.infer<typeof viewTypeSchema>;

export const FILTER_OPERATORS = [
	"equals",
	"not-equals",
	"contains",
	"not-contains",
	"starts-with",
	"ends-with",
	"is-empty",
	"is-not-empty",
	"greater-than",
	"greater-or-equal",
	"less-than",
	"less-or-equal",
	"before",
	"after",
	"on-or-before",
	"on-or-after",
] as const;
export const filterOperatorSchema = z.enum(FILTER_OPERATORS);
export type FilterOperator = z.infer<typeof filterOperatorSchema>;

/** Other names for operators, as people and other apps write them. */
const OPERATOR_ALIASES: Record<string, FilterOperator> = {
	"does-not-contain": "not-contains",
	is: "equals",
	"is-not": "not-equals",
};

/** An operator by its name or one of its other names (`is`, `is-not`). */
const operatorSchema = z.preprocess(
	(value) =>
		typeof value === "string" ? (OPERATOR_ALIASES[value] ?? value) : value,
	filterOperatorSchema
);

export const filterConditionSchema = z.object({
	operator: operatorSchema,
	/** Property id. */
	property: z.string().min(1),
	value: propertyValueSchema.optional(),
});
export type FilterCondition = z.infer<typeof filterConditionSchema>;

export interface FilterGroup {
	conditions: (FilterCondition | FilterGroup)[];
	op: "and" | "or";
}
export const filterGroupSchema: z.ZodType<FilterGroup> = z.lazy(() =>
	z.object({
		conditions: z.array(z.union([filterConditionSchema, filterGroupSchema])),
		op: z.enum(["and", "or"]),
	})
);

export const sortSchema = z.object({
	direction: z.enum(["asc", "desc"]),
	property: z.string().min(1),
});
export type Sort = z.infer<typeof sortSchema>;

export const viewSchema = z.object({
	/** Calendar: the date property that places rows on days. */
	dateProperty: z.string().nullable(),
	filter: filterGroupSchema.nullable(),
	/** Board: the select or status property that makes the columns. */
	groupBy: z.string().nullable(),
	id: z.string().min(1),
	name: z.string().min(1),
	/** Visible property ids in display order; the title is always shown. */
	properties: z.array(z.string()),
	sorts: z.array(sortSchema),
	type: viewTypeSchema,
	/** Table column widths in px, by property id. */
	widths: z.record(z.string(), z.number().positive()),
});
export type View = z.infer<typeof viewSchema>;

export const viewInputSchema = viewSchema.partial().extend({
	name: z.string().min(1),
	type: viewTypeSchema,
});
export type ViewInput = z.infer<typeof viewInputSchema>;

/** A complete view from partial input, with defaults for missing fields. */
export const normalizeView = (input: ViewInput, id: string): View => ({
	dateProperty: input.dateProperty ?? null,
	filter: input.filter ?? null,
	groupBy: input.groupBy ?? null,
	id: input.id ?? id,
	name: input.name,
	properties: input.properties ?? [],
	sorts: input.sorts ?? [],
	type: input.type,
	widths: input.widths ?? {},
});

export const isFilterGroup = (
	node: FilterCondition | FilterGroup
): node is FilterGroup => "conditions" in node;

const viewInputsSchema = z.array(z.unknown());

/**
 * The views in a database note's `database` key, complete with defaults.
 * A view that does not parse is left out, so one bad entry does not hide
 * the others; ids missing or repeated get one from their position.
 */
export const viewsOf = (database: unknown): View[] => {
	const raw =
		database && typeof database === "object" && "views" in database
			? viewInputsSchema.safeParse(database.views)
			: null;
	const views: View[] = [];
	const ids = new Set<string>();
	for (const [index, item] of (raw?.success ? raw.data : []).entries()) {
		const parsed = viewInputSchema.safeParse(item);
		if (parsed.success) {
			const view = normalizeView(parsed.data, `view-${index + 1}`);
			const id = ids.has(view.id) ? `view-${index + 1}` : view.id;
			ids.add(id);
			views.push({ ...view, id });
		}
	}
	return views;
};

/** A view as front matter: only the fields that differ from their defaults. */
export const viewToFrontMatter = (view: View): ViewInput => {
	const out: ViewInput = { id: view.id, name: view.name, type: view.type };
	if (view.filter && view.filter.conditions.length > 0) {
		out.filter = view.filter;
	}
	if (view.sorts.length > 0) {
		out.sorts = view.sorts;
	}
	if (view.properties.length > 0) {
		out.properties = view.properties;
	}
	if (view.groupBy) {
		out.groupBy = view.groupBy;
	}
	if (view.dateProperty) {
		out.dateProperty = view.dateProperty;
	}
	if (Object.keys(view.widths).length > 0) {
		out.widths = view.widths;
	}
	return out;
};
