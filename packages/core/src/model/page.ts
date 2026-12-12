import { z } from "zod";

/** Colours shared by covers, select options and callouts (see app-ui.md). */
export const PAGE_COLORS = [
	"gray",
	"red",
	"orange",
	"yellow",
	"green",
	"blue",
	"purple",
	"pink",
	"brand",
] as const;
export const pageColorSchema = z.enum(PAGE_COLORS);
export type PageColor = z.infer<typeof pageColorSchema>;

/**
 * `page` is a Markdown note, `database` is a note whose rows are the notes in
 * its folder, `folder` is a plain folder with no note of the same name.
 */
export const pageKindSchema = z.enum(["page", "database", "folder"]);
export type PageKind = z.infer<typeof pageKindSchema>;

export const coverSchema = z.discriminatedUnion("kind", [
	z.object({ color: pageColorSchema, kind: z.literal("color") }),
	z.object({
		kind: z.literal("image"),
		/** Vertical focus point from 0 (top) to 1 (bottom). */
		offsetY: z.number().min(0).max(1),
		/** Workspace-relative path, for example `attachments/cover.png`. */
		src: z.string().min(1),
	}),
]);
export type Cover = z.infer<typeof coverSchema>;

export const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const pageMetaSchema = z.object({
	cover: coverSchema.nullable(),
	created: isoDateTimeSchema,
	favorite: z.boolean(),
	icon: z.string().nullable(),
	id: z.string().min(1),
	kind: pageKindSchema,
	/** Fractional index among siblings; null sorts after ordered siblings by title. */
	order: z.string().nullable(),
	parentId: z.string().nullable(),
	template: z.boolean(),
	title: z.string(),
	trashedAt: isoDateTimeSchema.nullable(),
	updated: isoDateTimeSchema,
});
export type PageMeta = z.infer<typeof pageMetaSchema>;

/** Fields a client may change directly; title, parent and order have their own operations. */
export const pageMetaPatchSchema = z
	.object({
		cover: coverSchema.nullable(),
		favorite: z.boolean(),
		icon: z.string().nullable(),
		template: z.boolean(),
	})
	.partial();
export type PageMetaPatch = z.infer<typeof pageMetaPatchSchema>;

/** A page in the tree index, with its workspace-relative file path. */
export const pageEntrySchema = pageMetaSchema.extend({
	/** `Projects/Launch plan.md`, a folder path for folders, under `.trash/` when trashed. */
	path: z.string(),
});
export type PageEntry = z.infer<typeof pageEntrySchema>;

export const UNTITLED = "Untitled";

/** Front matter keys Ground reads and writes itself (see docs/format.md). */
export const GROUND_KEYS = [
	"id",
	"title",
	"icon",
	"cover",
	"cover-position",
	"favorite",
	"template",
	"order",
	"created",
	"database",
] as const;
export type GroundKey = (typeof GROUND_KEYS)[number];

const groundKeySet = new Set<string>(GROUND_KEYS);
export const isGroundKey = (key: string): key is GroundKey =>
	groundKeySet.has(key.toLowerCase());
