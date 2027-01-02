import { createMemory, type Memory } from "@/lib/memory";
import { movedPath, storageKey } from "@/lib/open-pages";
import type { Workspace } from "@/lib/workspace";

/**
 * What the user opened, searched, moved pages to, pinned and picked as an
 * icon, for the command palette, "Move to" and the icon picker. Each
 * workspace has its own.
 */

/** Pages and files: the ones opened last, and the pinned ones. */
export const OPENED = "search-opened";
/** Searches that led to a page. */
export const SEARCHES = "search-searches";
/** Where pages were moved to, and the pinned places. */
export const PLACES = "move-places";
/** Emoji picked as an icon, each in the skin tone it was picked in. */
export const EMOJI = "icon-emoji";

/** The top level among PLACES, which has no path of its own. */
export const TOP_LEVEL = "";

const MEMORY_KEY = "ground:memory";
/** The list of opened pages from before the memory. */
const OLD_KEY = "ground:recent";
/** The emoji from before, one list for every workspace. */
const OLD_EMOJI_KEY = "ground.recentEmoji";

const memories = new Map<string, Memory>();

export const memoryOf = (workspace: Workspace): Memory => {
	const known = memories.get(workspace.id);
	if (known) {
		return known;
	}
	const memory = createMemory({
		key: storageKey(MEMORY_KEY, workspace),
		old: [
			{ key: storageKey(OLD_KEY, workspace), name: OPENED },
			{ key: OLD_EMOJI_KEY, name: EMOJI, shared: true },
		],
	});
	memories.set(workspace.id, memory);
	return memory;
};

/** The pages and files opened last, newest first. */
export const readRecent = (workspace: Workspace): string[] =>
	memoryOf(workspace)
		.listOf(OPENED)
		.recent.map(({ id }) => id);

export const rememberRecent = (workspace: Workspace, path: string) => {
	memoryOf(workspace).add(OPENED, { id: path });
};

export const rememberEmoji = (workspace: Workspace, emoji: string) => {
	memoryOf(workspace).add(EMOJI, { id: emoji });
};

/** Takes the remembered pages along when `from`, and all inside it, moved to `to`. */
export const followMoves = (workspace: Workspace, from: string, to: string) => {
	memoryOf(workspace).rename([OPENED, PLACES], (path) =>
		movedPath(path, from, to)
	);
};
