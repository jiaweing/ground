/**
 * A page with its editor, all of it in one download but started in steps
 * (app-parts.ts). A plain import starts everything in one go, one long task
 * on a slow phone. `require` starts a file only when it
 * is called. Only files of our own here: it keeps all that a file exports.
 */

/** What the page is made of, the lowest first. */
export const before: readonly (() => unknown)[] = [
	() => require("@/lib/pages"),
	() => require("@ground/editor/react/elements"),
	() => require("@ground/editor/react/block-gutter"),
	() => require("@ground/editor/react/ground-editor"),
];

/** The page itself, quick once the steps are done. */
export const pageViewNow = () =>
	(require("@/components/page-view") as typeof import("@/components/page-view"))
		.PageView;
