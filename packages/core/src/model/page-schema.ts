import { z } from "zod";
import { PAGE_COLORS, PAGE_KINDS, type PageKind } from "./page";

/** Page records as they are checked when they come from outside (a Yjs document, the sync server). */

export const pageColorSchema = z.enum(PAGE_COLORS);

export const pageKindSchema: z.ZodType<PageKind> = z.enum(PAGE_KINDS);

export const coverSchema = z.discriminatedUnion("kind", [
	z.object({ color: pageColorSchema, kind: z.literal("color") }),
	z.object({
		kind: z.literal("image"),
		offsetY: z.number().min(0).max(1),
		src: z.string().min(1),
	}),
]);

export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const pageMetaSchema = z.object({
	cover: coverSchema.nullable(),
	created: isoDateTimeSchema,
	favorite: z.boolean(),
	icon: z.string().nullable(),
	id: z.string().min(1),
	kind: pageKindSchema,
	order: z.string().nullable(),
	parentId: z.string().nullable(),
	template: z.boolean(),
	title: z.string(),
	trashedAt: isoDateTimeSchema.nullable(),
	updated: isoDateTimeSchema,
});
