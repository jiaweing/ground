"use client";

import { storedChoice } from "@/lib/stored-choice";

/**
 * How the sidebar shows the pages (docs/design/app-ui.md, Page views).
 * tree: every level at once, with branch lines; list and grid: one level at
 * a time, as rows or as tiles.
 */
export type PagesView = "tree" | "list" | "grid";

export const PAGES_VIEWS = [
	"tree",
	"list",
	"grid",
] as const satisfies readonly PagesView[];

export const { set: setPagesView, useChoice: usePagesView } =
	storedChoice<PagesView>("ground:pages-view", PAGES_VIEWS);
