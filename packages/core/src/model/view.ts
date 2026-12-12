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

export const filterConditionSchema = z.object({
	operator: filterOperatorSchema,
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
