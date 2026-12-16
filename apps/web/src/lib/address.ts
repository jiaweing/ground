/**
 * The address: `?page=` is the open page and `?workspace=` the workspace it
 * is in, so Back, Forward and reload find both. The workspace is left out
 * while there is only one.
 */

import { OWN_PAGES, type WorkspaceEntry } from "@/lib/workspaces";

const PAGE_PARAM = "page";
const WORKSPACE_PARAM = "workspace";
/** A database's open view. */
const VIEW_PARAM = "view";

const param = (name: string): string | null =>
	typeof window === "undefined"
		? null
		: new URLSearchParams(window.location.search).get(name);

export const pageInUrl = (): string | null => param(PAGE_PARAM);

export const workspaceInUrl = (): string | null => param(WORKSPACE_PARAM);

/** The workspace the address is in, or undefined when it is no longer on the list. */
export const entryInUrl = (
	entries: readonly WorkspaceEntry[]
): WorkspaceEntry | undefined => {
	const id = workspaceInUrl() ?? OWN_PAGES.id;
	return (
		entries.find((entry) => entry.id === id) ??
		(entries.length === 1 ? entries[0] : undefined)
	);
};

/** Puts a page and its workspace in the address, as a new step or in place of this one. */
export const showInUrl = (
	page: string | null,
	workspace: string | null,
	mode: "push" | "replace"
): void => {
	if (pageInUrl() === page && workspaceInUrl() === workspace) {
		return;
	}
	const url = new URL(window.location.href);
	if (pageInUrl() !== page) {
		// The view belongs to that page only.
		url.searchParams.delete(VIEW_PARAM);
	}
	for (const [name, value] of [
		[WORKSPACE_PARAM, workspace],
		[PAGE_PARAM, page],
	] as const) {
		if (value === null) {
			url.searchParams.delete(name);
		} else {
			url.searchParams.set(name, value);
		}
	}
	const state = { groundPage: page };
	if (mode === "push") {
		window.history.pushState(state, "", url);
	} else {
		window.history.replaceState(state, "", url);
	}
};
