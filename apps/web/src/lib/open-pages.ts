import { fileKindOf } from "@ground/core/files/kinds";
import { ATTACHMENTS_DIR } from "@ground/core/files/paths";
import { fileNode } from "@ground/core/files/tree";
import type { ScanOptions } from "@/lib/desktop-folder";
import { GUIDE_PATH, writeGuide } from "@/lib/guide";
import {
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

export const findPath = (
	nodes: TreeNode[],
	path: string
): TreeNode[] | null => {
	for (const node of nodes) {
		if (node.path === path) {
			return [node];
		}
		const inner = findPath(node.children, path);
		if (inner) {
			return [node, ...inner];
		}
	}
	return null;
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
	const written = await writeGuide(workspace).then(
		() => true,
		() => false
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
	/** The page or file to show, or null when there is none. */
	start: string | null;
	trash: TreeNode[];
}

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
	const [scanned, trash] = await Promise.all([
		scanWorkspace(workspace, options),
		scanTrash(workspace).then(trashedPages, () => []),
	]);
	const { guide, nodes } = await withGuide(workspace, scanned);
	const wanted = [
		asked,
		guide ? GUIDE_PATH : null,
		urlPage ? pathNow(workspace.id, urlPage) : null,
		localStorage.getItem(storageKey(LAST_PAGE_KEY, workspace)),
	];
	const start =
		wanted
			.map((path) => (path ? nodeAt(nodes, path)?.at(-1) : undefined))
			.find(Boolean) || firstPage(nodes);
	return {
		expanded: JSON.parse(
			localStorage.getItem(storageKey(EXPANDED_KEY, workspace)) ?? "[]"
		),
		nodes,
		start: start && start.kind !== "folder" ? start.path : null,
		trash,
	};
};
