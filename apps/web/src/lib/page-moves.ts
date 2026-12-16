import { placeAt } from "@ground/core/files/order";
import { childrenDirOf, dirname } from "@ground/core/files/paths";
import {
	movePage,
	pageDirOf,
	setPageOrder,
	type TreeNode,
	type Workspace,
} from "@/lib/workspace";

/** Where a page dropped on a sidebar row goes: above it, below it, or inside it. */
export type DropPlace = "after" | "before" | "inside";

interface Slot {
	/** The page or folder the node is in; null at the top. */
	parent: TreeNode | null;
	/** The list the node is in, as the sidebar shows it. */
	siblings: TreeNode[];
}

const slotOf = (
	nodes: TreeNode[],
	path: string,
	parent: TreeNode | null = null
): Slot | null => {
	for (const node of nodes) {
		if (node.path === path) {
			return { parent, siblings: nodes };
		}
		const inner = slotOf(node.children, path, node);
		if (inner) {
			return inner;
		}
	}
	return null;
};

/** Whether `path` is `node` or one of its subpages. */
const isWithin = (path: string, node: TreeNode): boolean => {
	if (path === node.path) {
		return true;
	}
	const dir = node.kind === "page" ? childrenDirOf(node.path) : node.path;
	return path.startsWith(`${dir}/`);
};

/**
 * Whether a dragged page can land there: not on a file (files keep their own
 * order below the pages), not on itself or inside its own subpages, not into a database (its rows show in its grid), and not
 * "inside" the page it is already in.
 */
export const canDrop = (
	node: TreeNode,
	target: TreeNode,
	place: DropPlace
): boolean => {
	if (
		node.kind !== "page" ||
		target.kind === "file" ||
		isWithin(target.path, node)
	) {
		return false;
	}
	if (place === "inside") {
		return !target.database && dirname(node.path) !== pageDirOf(target);
	}
	return true;
};

/**
 * Whether several dragged pages can land there together: each one can go
 * there, and "inside" moves at least one of them.
 */
export const canDropAll = (
	nodes: readonly TreeNode[],
	target: TreeNode,
	place: DropPlace
): boolean => {
	if (nodes.length === 0 || target.kind === "file") {
		return false;
	}
	if (place !== "inside") {
		return nodes.every((node) => canDrop(node, target, place));
	}
	const blocked = nodes.some(
		(node) =>
			node.kind !== "page" || isWithin(target.path, node) || target.database
	);
	return !blocked && nodes.some((node) => canDrop(node, target, place));
};

/**
 * The pages among `nodes` that are not inside another of them: moving,
 * copying or trashing a page takes its subpages along.
 */
export const outermost = (nodes: readonly TreeNode[]): TreeNode[] =>
	nodes.filter(
		(node) =>
			!nodes.some((other) => other !== node && isWithin(node.path, other))
	);

/** A page or folder that pages can move into, with the titles above it. */
export interface MoveTarget {
	node: TreeNode;
	/** The titles of the pages and folders it sits in, top first. */
	trail: string[];
}

/**
 * Where "Move to" can put `moving`, in tree order: every page and folder they
 * can go inside, so not themselves, their subpages, a database or the place
 * they are already in.
 */
export const moveTargets = (
	nodes: readonly TreeNode[],
	moving: readonly TreeNode[],
	trail: string[] = [],
	out: MoveTarget[] = []
): MoveTarget[] => {
	for (const node of nodes) {
		if (canDropAll(moving, node, "inside")) {
			out.push({ node, trail });
		}
		// A database's rows show in its grid; nothing goes inside them here.
		if (!node.database) {
			moveTargets(node.children, moving, [...trail, node.title], out);
		}
	}
	return out;
};

/**
 * The top-level page `moving` goes after to land at the end of the top
 * level, or null when they are all there already.
 */
export const topLevelTarget = (
	nodes: readonly TreeNode[],
	moving: readonly TreeNode[]
): TreeNode | null => {
	const roots = new Set(nodes.map((node) => node.path));
	if (moving.every((node) => roots.has(node.path))) {
		return null;
	}
	return nodes.findLast((node) => canDropAll(moving, node, "after")) ?? null;
};

/**
 * Moves `node` next to or into `target` and writes the `order` keys that put
 * it there (docs/format.md, `order`). Returns the page's new path.
 */
export const dropPage = async (
	workspace: Workspace,
	tree: TreeNode[],
	node: TreeNode,
	target: TreeNode,
	place: DropPlace
): Promise<string> => {
	if (place === "inside") {
		const moved = await movePage(workspace, node.path, target);
		// Among its new siblings it sorts by title, not by a key from elsewhere.
		if (node.order !== null) {
			await setPageOrder(workspace, moved, null);
		}
		return moved;
	}
	const slot = slotOf(tree, target.path);
	if (!slot) {
		return node.path;
	}
	const moved = await movePage(workspace, node.path, slot.parent);
	// Folders have no `order`; the page's place counts the pages shown above it.
	const shown = slot.siblings.filter((sibling) => sibling.path !== node.path);
	const pages = shown.filter((sibling) => sibling.kind === "page");
	const above = shown
		.slice(
			0,
			shown.findIndex((sibling) => sibling.path === target.path)
		)
		.filter((sibling) => sibling.kind === "page").length;
	const index = above + (place === "after" && target.kind === "page" ? 1 : 0);
	const placement = placeAt(
		pages.map((page) => page.order),
		index
	);
	await Promise.all([
		...placement.siblings.map(({ index: at, key }) => {
			const sibling = pages[at];
			return sibling
				? setPageOrder(workspace, sibling.path, key)
				: Promise.resolve();
		}),
		setPageOrder(workspace, moved, placement.key),
	]);
	return moved;
};
