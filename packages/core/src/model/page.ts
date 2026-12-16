/** What a page is. It has no schemas (page-schema.ts), so the app starts without zod. */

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
export type PageColor = (typeof PAGE_COLORS)[number];

/**
 * `page` is a Markdown note, `database` is a note whose rows are the notes in
 * its folder, `folder` is a plain folder with no note of the same name.
 */
export const PAGE_KINDS = ["page", "database", "folder"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

export type Cover =
	| { color: PageColor; kind: "color" }
	| {
			kind: "image";
			/** Vertical focus point from 0 (top) to 1 (bottom). */
			offsetY: number;
			/** Workspace-relative path, for example `attachments/cover.png`. */
			src: string;
	  };

export interface PageMeta {
	cover: Cover | null;
	/** ISO 8601 date time with offset, as are `trashedAt` and `updated`. */
	created: string;
	favorite: boolean;
	icon: string | null;
	id: string;
	kind: PageKind;
	/** Fractional index among siblings; null sorts after ordered siblings by title. */
	order: string | null;
	parentId: string | null;
	template: boolean;
	title: string;
	trashedAt: string | null;
	updated: string;
}

/** Fields a client may change directly; title, parent and order have their own operations. */
export type PageMetaPatch = Partial<
	Pick<PageMeta, "cover" | "favorite" | "icon" | "template">
>;

/** A page in the tree index, with its workspace-relative file path. */
export interface PageEntry extends PageMeta {
	/** `Projects/Launch plan.md`, a folder path for folders, under `.trash/` when trashed. */
	path: string;
}

const ISO_DATE_TIME =
	/^(\d{4})-(0[1-9]|1[0-2])-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

/** Whether `text` is an ISO 8601 date time with an offset, on a day that exists. */
export const isIsoDateTime = (text: string): boolean => {
	const [, year, month, day] = (ISO_DATE_TIME.exec(text) ?? []).map(Number);
	if (year === undefined || month === undefined || day === undefined) {
		return false;
	}
	const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
	const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
	return day >= 1 && day <= (days[month - 1] ?? 0);
};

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
