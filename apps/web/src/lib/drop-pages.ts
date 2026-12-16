import { placeAt } from "@ground/core/files/order";
import { findPath } from "@/lib/open-pages";
import { canDrop, type DropPlace } from "@/lib/page-moves";
import { movePage, setPageOrder } from "@/lib/pages";
import { scanWorkspace, type TreeNode, type Workspace } from "@/lib/workspace";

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

/**
 * Moves `node` next to or into `target` and writes the `order` keys that put
 * it there (docs/format.md, `order`). Returns the page's new path.
 */
const dropPage = async (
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

/**
 * Moves pages one at a time: all inside `target`, or each below the one
 * moved before it. Says whether any moved; `onMove` hears each move.
 */
export const dropAll = async (
	workspace: Workspace,
	start: TreeNode[],
	paths: string[],
	target: string,
	place: DropPlace,
	onMove: (from: string, to: string, into?: string) => void
): Promise<boolean> => {
	let scanned = start;
	let onto = target;
	let at = place;
	let moved = false;
	for (const path of paths) {
		const moving = findPath(scanned, path)?.at(-1);
		const ontoNode = findPath(scanned, onto)?.at(-1);
		if (!(moving && ontoNode && canDrop(moving, ontoNode, at))) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: each page's place depends on the one moved before it
		const to = await dropPage(workspace, scanned, moving, ontoNode, at);
		onMove(moving.path, to, at === "inside" ? ontoNode.path : undefined);
		moved = true;
		if (at !== "inside") {
			onto = to;
			at = "after";
		}
		scanned = await scanWorkspace(workspace);
	}
	return moved;
};
