import type { TreeNode } from "@/lib/workspace";

/** One line of the sidebar: a page, file or folder, or what stands for an open one with nothing inside. */
export interface Line {
	/** Whether the row has a chevron: there is something inside, or it is open. */
	chevron: boolean;
	depth: number;
	/** The line that says `node` has nothing inside. */
	empty: boolean;
	/** The first and the last row among its siblings. */
	first: boolean;
	last: boolean;
	node: TreeNode;
	parent: string | null;
	/** The depths above whose branch runs on past this row. */
	trunks: readonly number[];
}

/** Whether something can be inside `node` here; a database's rows show in its own grid. */
export const isBranch = (node: TreeNode): boolean =>
	node.kind === "folder" || (!node.database && node.children.length > 0);

const TOP = { depth: 0, parent: null, trunks: [] };

/** The lines in the order the sidebar shows them: open pages and folders show what is inside. */
export const linesOf = (
	nodes: readonly TreeNode[],
	expanded: ReadonlySet<string>,
	under: Pick<Line, "depth" | "parent" | "trunks"> = TOP,
	lines: Line[] = []
): Line[] => {
	const { depth, trunks } = under;
	for (const [index, node] of nodes.entries()) {
		const open = !node.database && expanded.has(node.path);
		const last = index === nodes.length - 1;
		lines.push({
			...under,
			chevron: isBranch(node) || open,
			empty: false,
			first: index === 0,
			last,
			node,
		});
		if (!open) {
			continue;
		}
		const inside = {
			depth: depth + 1,
			parent: node.path,
			// The top level has no branch of its own to run on.
			trunks: last || depth === 0 ? trunks : [...trunks, depth],
		};
		if (node.children.length > 0) {
			linesOf(node.children, expanded, inside, lines);
		} else {
			lines.push({
				...inside,
				chevron: false,
				empty: true,
				first: true,
				last: true,
				node,
			});
		}
	}
	return lines;
};

/** The node at `path` with the ones it sits in, top first. */
export const findPath = (
	nodes: readonly TreeNode[],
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

/** A level the user went to, and the page that was open then. */
export interface Entered {
	page: string | null;
	/** The page or folder whose inside shows; null for the top level. */
	path: string | null;
}

/**
 * The page or folder whose inside the list and the grid show, with the ones
 * it sits in, top first; empty for the top level. It is where the user went,
 * until another page opens or it is gone; else it is where the open page is.
 * A database's rows show in its own grid, so it stops above one.
 */
export const levelOf = (
	nodes: readonly TreeNode[],
	open: string | null,
	entered: Entered | null
): TreeNode[] => {
	if (entered?.page === open) {
		const trail = entered.path === null ? [] : findPath(nodes, entered.path);
		if (trail) {
			return trail;
		}
	}
	const trail = open === null ? null : findPath(nodes, open);
	if (!trail) {
		return [];
	}
	const database = trail.findIndex((node) => node.database);
	return trail.slice(0, database === -1 ? -1 : database);
};
