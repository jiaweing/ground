import type { PageEntry } from "./page";

export interface TreeNode {
	children: TreeNode[];
	page: PageEntry;
}

const collator = new Intl.Collator(undefined, {
	numeric: true,
	sensitivity: "base",
});

/**
 * Sibling order: pages with an `order` key first, by key; then the rest by
 * title in natural order, as Obsidian's file explorer sorts them.
 */
export const compareSiblings = (a: PageEntry, b: PageEntry): number => {
	if (a.order !== null && b.order !== null) {
		if (a.order !== b.order) {
			return a.order < b.order ? -1 : 1;
		}
		return a.id < b.id ? -1 : 1;
	}
	if (a.order !== null) {
		return -1;
	}
	if (b.order !== null) {
		return 1;
	}
	return collator.compare(a.title, b.title) || (a.id < b.id ? -1 : 1);
};

/** Group live (not trashed) pages by parent id, each list sorted. */
export const childrenByParent = (
	pages: Iterable<PageEntry>
): Map<string | null, PageEntry[]> => {
	const groups = new Map<string | null, PageEntry[]>();
	for (const page of pages) {
		if (page.trashedAt !== null) {
			continue;
		}
		const list = groups.get(page.parentId);
		if (list) {
			list.push(page);
		} else {
			groups.set(page.parentId, [page]);
		}
	}
	for (const list of groups.values()) {
		list.sort(compareSiblings);
	}
	return groups;
};

/** Nested tree of live pages from a flat list. */
export const buildTree = (pages: Iterable<PageEntry>): TreeNode[] => {
	const groups = childrenByParent(pages);
	const build = (parentId: string | null): TreeNode[] =>
		(groups.get(parentId) ?? []).map((page) => ({
			children: build(page.id),
			page,
		}));
	return build(null);
};

/** Flatten the tree depth first, as the sidebar shows it, with depth. */
export const flattenTree = (
	nodes: TreeNode[],
	isExpanded: (id: string) => boolean = () => true,
	depth = 0,
	out: { page: PageEntry; depth: number; hasChildren: boolean }[] = []
): { page: PageEntry; depth: number; hasChildren: boolean }[] => {
	for (const node of nodes) {
		out.push({
			depth,
			hasChildren: node.children.length > 0,
			page: node.page,
		});
		if (node.children.length > 0 && isExpanded(node.page.id)) {
			flattenTree(node.children, isExpanded, depth + 1, out);
		}
	}
	return out;
};
