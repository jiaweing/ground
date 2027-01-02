import { fileKindOf } from "@ground/core/files/kinds";
import { ATTACHMENTS_DIR } from "@ground/core/files/paths";
import { fileNode } from "@ground/core/files/tree";
import type { ScanOptions } from "@/lib/desktop-folder";
import { GUIDE_PATH } from "@/lib/first-visit";
import { findPath } from "@/lib/page-rows";
import { part } from "@/lib/parts";
import { rememberedPages } from "@/lib/remembered-pages";
import {
	hasFile,
	scanTrash,
	scanWorkspace,
	type TreeNode,
	trashedPages,
	type Workspace,
} from "@/lib/workspace";

/** Reading a workspace for the app: its pages, its trash and where the user left off. */

export const LAST_PAGE_KEY = "ground:last-page";
export const EXPANDED_KEY = "ground:expanded";
/** Bumped when people who already had pages should get the guide too. */
const GUIDE_KEY = "ground:guide-2";

/** The text of the guide, which a workspace gets once. */
export const guide = part(() => import("@/lib/guide"));

/** What is remembered for each workspace on its own. */
export const storageKey = (base: string, workspace: Workspace) =>
	`${base}:${workspace.id}`;

/** Where `path` is after the page at `from` moved to `to`, with its subpages. */
export const movedPath = (path: string, from: string, to: string): string => {
	if (path === from) {
		return to;
	}
	const fromDir = `${from.slice(0, -".md".length)}/`;
	return path.startsWith(fromDir)
		? `${to.slice(0, -".md".length)}/${path.slice(fromDir.length)}`
		: path;
};

/** Page renames since the app started, by workspace, so an older address still finds its page. */
const renames = new Map<string, { from: string; to: string }[]>();

export const noteRename = (id: string, from: string, to: string) => {
	renames.set(id, [...(renames.get(id) ?? []), { from, to }]);
};

/** Where the page an address names is now. */
export const pathNow = (id: string, path: string): string =>
	(renames.get(id) ?? []).reduce(
		(at, move) => movedPath(at, move.from, move.to),
		path
	);

/** Whether the last rename took the page at `from` to `to`. */
export const isRenamed = (id: string, from: string, to: string): boolean => {
	const last = renames.get(id)?.at(-1);
	return (
		from !== to &&
		last !== undefined &&
		movedPath(from, last.from, last.to) === to
	);
};

/**
 * What `path` opens, with the rows above it; null when there is nothing. The
 * attachments folder is not in the tree, and its files open from the pages
 * that link to them.
 */
export const nodeAt = (nodes: TreeNode[], path: string): TreeNode[] | null =>
	findPath(nodes, path) ??
	(path.startsWith(`${ATTACHMENTS_DIR}/`) && fileKindOf(path)
		? [fileNode(path)]
		: null);

const firstPage = (nodes: TreeNode[]): TreeNode | null => {
	for (const node of nodes) {
		if (node.kind === "page") {
			return node;
		}
		const inner = firstPage(node.children);
		if (inner) {
			return inner;
		}
	}
	return null;
};

/**
 * The first time Ground opens its own storage, it writes the Getting started
 * page and opens it, also when pages are already there. Only once: trashing
 * the guide later does not bring it back, and a folder the user picked is
 * left alone. "Getting started" in the workspace menu adds it again.
 */
const withGuide = async (
	workspace: Workspace,
	nodes: TreeNode[]
): Promise<{ guide: boolean; nodes: TreeNode[] }> => {
	const key = storageKey(GUIDE_KEY, workspace);
	const seen = localStorage.getItem(key);
	localStorage.setItem(key, "1");
	if (seen || workspace.local || findPath(nodes, GUIDE_PATH)) {
		return { guide: false, nodes };
	}
	const written = await guide
		.load()
		.then(({ writeGuide }) => writeGuide(workspace))
		.then(
			() => true,
			() => {
				localStorage.removeItem(key);
				return false;
			}
		);
	return written
		? { guide: true, nodes: await scanWorkspace(workspace) }
		: { guide: false, nodes };
};

/** What a workspace opens with. */
export interface Pages {
	/** The rows that were open in the tree. */
	expanded: string[];
	nodes: TreeNode[];
	/** The list is from last time, so the folder still has to be read. */
	remembered: boolean;
	/** The page or file to show, or null when there is none. */
	start: string | null;
	trash: TreeNode[];
}

const readExpanded = (workspace: Workspace): string[] =>
	JSON.parse(localStorage.getItem(storageKey(EXPANDED_KEY, workspace)) ?? "[]");

/** The trashed pages to list; none when the trash cannot be read. */
export const readTrash = (workspace: Workspace): Promise<TreeNode[]> =>
	scanTrash(workspace).then(trashedPages, () => []);

/**
 * Reads a workspace: the tree, the trash and the page to show. That is the
 * page asked for, the guide the first time, the page in the address after a
 * reload, then the page open last time.
 */
export const readPages = async (
	workspace: Workspace,
	{ asked, urlPage }: { asked?: string; urlPage?: string | null },
	options?: ScanOptions
): Promise<Pages> => {
	if (!localStorage.getItem(storageKey(GUIDE_KEY, workspace))) {
		// Fetched while the folder is read, so the first visit does not wait for it.
		guide.load().catch(() => undefined);
	}
	const [scanned, trash] = await Promise.all([
		scanWorkspace(workspace, options),
		readTrash(workspace),
	]);
	const { guide: added, nodes } = await withGuide(workspace, scanned);
	const wanted = [
		asked,
		added ? GUIDE_PATH : null,
		urlPage ? pathNow(workspace.id, urlPage) : null,
		localStorage.getItem(storageKey(LAST_PAGE_KEY, workspace)),
	];
	const start =
		wanted
			.map((path) => (path ? nodeAt(nodes, path)?.at(-1) : undefined))
			.find(Boolean) || firstPage(nodes);
	return {
		expanded: readExpanded(workspace),
		nodes,
		remembered: false,
		start: start && start.kind !== "folder" ? start.path : null,
		trash,
	};
};

/**
 * The pages of a workspace opened before, from the list of last time. Null
 * when the folder has to be read first: the page to show is not on the list,
 * or its file is gone, which is also how a folder that moved is noticed.
 */
const fromMemory = async (
	workspace: Workspace,
	urlPage: string | null | undefined
): Promise<Pages | null> => {
	if (!localStorage.getItem(storageKey(GUIDE_KEY, workspace))) {
		return null;
	}
	const list = await rememberedPages(workspace.id);
	if (!list) {
		return null;
	}
	const path = urlPage
		? pathNow(workspace.id, urlPage)
		: localStorage.getItem(storageKey(LAST_PAGE_KEY, workspace));
	const start = path ? nodeAt(list.nodes, path)?.at(-1) : firstPage(list.nodes);
	if (
		!start ||
		start.kind === "folder" ||
		!(await hasFile(workspace, start.path))
	) {
		return null;
	}
	return {
		...list,
		expanded: readExpanded(workspace),
		remembered: true,
		start: start.path,
	};
};

/** What a workspace opens with: the list of last time, else what its folder holds. */
export const openPages = async (
	workspace: Workspace,
	urlPage: string | null | undefined,
	options: ScanOptions
): Promise<Pages> =>
	(await fromMemory(workspace, urlPage)) ??
	readPages(workspace, { urlPage }, options);
