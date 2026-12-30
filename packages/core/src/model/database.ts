import { z } from "zod";
import { GROUND_KEYS, isGroundKey } from "./page";
import { pageColorSchema } from "./page-schema";

export const PROPERTY_TYPES = [
	"title",
	"text",
	"number",
	"select",
	"multi-select",
	"status",
	"date",
	"checkbox",
	"url",
	"place",
	"relation",
] as const;
export const propertyTypeSchema = z.enum(PROPERTY_TYPES);
export type PropertyType = z.infer<typeof propertyTypeSchema>;

export const selectOptionSchema = z.object({
	color: pageColorSchema,
	id: z.string().min(1),
	name: z.string().min(1),
});
export type SelectOption = z.infer<typeof selectOptionSchema>;

export const STATUS_GROUPS = ["todo", "in-progress", "done"] as const;
export const statusGroupSchema = z.enum(STATUS_GROUPS);
export type StatusGroup = z.infer<typeof statusGroupSchema>;

export const statusOptionSchema = selectOptionSchema.extend({
	group: statusGroupSchema,
});
export type StatusOption = z.infer<typeof statusOptionSchema>;

const base = {
	id: z.string().min(1),
	/** Also the front matter key of the value in each row note. */
	name: z.string().min(1),
};

export const propertyDefSchema = z.discriminatedUnion("type", [
	z.object({ ...base, type: z.literal("title") }),
	z.object({ ...base, type: z.literal("text") }),
	z.object({
		...base,
		format: z.enum(["number", "percent", "currency"]).default("number"),
		type: z.literal("number"),
	}),
	z.object({
		...base,
		options: z.array(selectOptionSchema),
		type: z.literal("select"),
	}),
	z.object({
		...base,
		options: z.array(selectOptionSchema),
		type: z.literal("multi-select"),
	}),
	z.object({
		...base,
		options: z.array(statusOptionSchema),
		type: z.literal("status"),
	}),
	z.object({
		...base,
		includeTime: z.boolean().default(false),
		type: z.literal("date"),
	}),
	z.object({ ...base, type: z.literal("checkbox") }),
	z.object({ ...base, type: z.literal("url") }),
	z.object({ ...base, type: z.literal("place") }),
	z.object({
		...base,
		/** Id of the database whose rows this property links to. */
		databaseId: z.string().min(1),
		type: z.literal("relation"),
	}),
]);
export type PropertyDef = z.infer<typeof propertyDefSchema>;
export type PropertyDefOf<T extends PropertyType> = Extract<
	PropertyDef,
	{ type: T }
>;

/** The title property maps to the row note's file name, never to front matter. */
export const TITLE_PROPERTY_ID = "title";

export const databaseSchemaSchema = z
	.object({ properties: z.array(propertyDefSchema) })
	.refine(
		(schema) =>
			schema.properties.filter((p) => p.type === "title").length === 1,
		{ message: "A database has exactly one title property" }
	)
	.refine(
		(schema) =>
			new Set(schema.properties.map((p) => p.name.toLowerCase())).size ===
			schema.properties.length,
		{ message: "Property names must be unique" }
	)
	.refine(
		(schema) =>
			schema.properties.every(
				(p) => p.type === "title" || !isGroundKey(p.name)
			),
		{ message: `Property names cannot be ${GROUND_KEYS.join(", ")}` }
	);
export type DatabaseSchema = z.infer<typeof databaseSchemaSchema>;

/**
 * A row value as it is stored in Yjs and in the row's front matter:
 * select and status are the option name, multi-select a list of names,
 * date `YYYY-MM-DD` or an ISO date time, place `Name (latitude, longitude)`,
 * relation a list of `[[wikilinks]]`.
 */
export const propertyValueSchema = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.array(z.string()),
	z.null(),
]);
export type PropertyValue = z.infer<typeof propertyValueSchema>;

/** Row values keyed by property name (the front matter key). */
export const rowValuesSchema = z.record(z.string(), propertyValueSchema);
export type RowValues = z.infer<typeof rowValuesSchema>;

export const defaultDatabaseSchema = (): DatabaseSchema => ({
	properties: [{ id: TITLE_PROPERTY_ID, name: "Name", type: "title" }],
});
