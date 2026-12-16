import { storageKey } from "@/lib/open-pages";
import type { Workspace } from "@/lib/workspace";

/** The pages opened last, newest first, for the command palette. */

const RECENT_KEY = "ground:recent";
const RECENT_KEPT = 20;

export const readRecent = (workspace: Workspace): string[] => {
	try {
		const list: unknown = JSON.parse(
			localStorage.getItem(storageKey(RECENT_KEY, workspace)) ?? "[]"
		);
		return Array.isArray(list)
			? list.filter((item) => typeof item === "string")
			: [];
	} catch {
		return [];
	}
};

export const rememberRecent = (workspace: Workspace, path: string) => {
	const next = [
		path,
		...readRecent(workspace).filter((other) => other !== path),
	].slice(0, RECENT_KEPT);
	localStorage.setItem(storageKey(RECENT_KEY, workspace), JSON.stringify(next));
};
