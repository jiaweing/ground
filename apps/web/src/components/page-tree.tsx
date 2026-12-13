"use client";

import { cn } from "@ground/ui/lib/utils";
import { ChevronRightIcon, PlusIcon, Table2Icon } from "lucide-react";
import type { TreeNode } from "@/lib/workspace";

/** Pages and folders, as the sidebar lists them (docs/design/app-ui.md, Sidebar). */
export function PageTree({
	currentPath,
	expanded,
	nodes,
	onCreate,
	onOpen,
	onToggle,
	touch,
}: {
	currentPath: string | null;
	expanded: ReadonlySet<string>;
	nodes: TreeNode[];
	onCreate: (parent: TreeNode) => void;
	onOpen: (node: TreeNode) => void;
	onToggle: (path: string) => void;
	/** Taller rows and always-visible buttons for phones. */
	touch: boolean;
}) {
	return (
		<ul className="m-0 list-none p-0">
			{nodes.map((node) => (
				<TreeRow
					currentPath={currentPath}
					depth={0}
					expanded={expanded}
					key={node.path}
					node={node}
					onCreate={onCreate}
					onOpen={onOpen}
					onToggle={onToggle}
					touch={touch}
				/>
			))}
		</ul>
	);
}

/**
 * A page with nothing inside shows no chevron: on hover only with a pointer,
 * and not at all on touch, where it would open nothing. A database never
 * shows one.
 */
function chevronVisibility(node: TreeNode, shown: boolean, touch: boolean) {
	if (node.database) {
		return "invisible";
	}
	if (shown) {
		return null;
	}
	return touch
		? "invisible"
		: "opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100";
}

/** The page's emoji; a database without one shows a table icon. */
function RowIcon({ node }: { node: TreeNode }) {
	if (node.icon && !node.icon.includes("/")) {
		return <span className="shrink-0 text-sm leading-none">{node.icon}</span>;
	}
	return node.database ? (
		<Table2Icon className="size-3.5 shrink-0 text-muted-foreground/70" />
	) : null;
}

function TreeRow({
	currentPath,
	depth,
	expanded,
	node,
	onCreate,
	onOpen,
	onToggle,
	touch,
}: {
	currentPath: string | null;
	depth: number;
	expanded: ReadonlySet<string>;
	node: TreeNode;
	onCreate: (parent: TreeNode) => void;
	onOpen: (node: TreeNode) => void;
	onToggle: (path: string) => void;
	touch: boolean;
}) {
	const open = expanded.has(node.path);
	const current = node.path === currentPath;
	// A folder or a page with pages inside keeps its chevron in view, so the
	// tree reads without an icon on every row.
	// A database's rows show in its grid, not here.
	const children = node.database ? [] : node.children;
	const branch = node.kind === "folder" || children.length > 0;
	return (
		<li>
			<div
				className={cn(
					"group/row flex items-center gap-2 rounded-xl pr-1 text-sm hover:bg-sidebar-accent hover:text-foreground has-[:focus-visible]:bg-sidebar-accent has-[:focus-visible]:text-foreground",
					touch ? "h-9" : "h-7",
					current
						? "bg-sidebar-accent font-medium text-foreground"
						: "text-muted-foreground"
				)}
				style={{ paddingLeft: 4 + depth * 12 }}
			>
				<button
					aria-expanded={open}
					aria-label={open ? `Collapse ${node.title}` : `Expand ${node.title}`}
					className={cn(
						"flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10",
						// Phones: the 20 px button keeps its place and takes a 36 px tap area.
						touch && "relative after:absolute after:-inset-2",
						chevronVisibility(node, branch || open, touch)
					)}
					onClick={() => onToggle(node.path)}
					type="button"
				>
					<ChevronRightIcon
						className={cn(
							"size-3.5 transition-transform duration-100",
							open && "rotate-90"
						)}
					/>
				</button>
				<button
					className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left outline-none"
					onClick={() =>
						node.kind === "page" ? onOpen(node) : onToggle(node.path)
					}
					type="button"
				>
					<RowIcon node={node} />
					<span className="truncate">{node.title}</span>
				</button>
				<button
					aria-label={`New ${node.database ? "row" : "page"} in ${node.title}`}
					className={cn(
						"flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10",
						touch && "relative after:absolute after:-inset-2",
						!touch &&
							"opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
					)}
					onClick={() => onCreate(node)}
					type="button"
				>
					<PlusIcon className="size-3.5" />
				</button>
			</div>
			{open && children.length > 0 ? (
				<ul className="m-0 list-none p-0">
					{children.map((child) => (
						<TreeRow
							currentPath={currentPath}
							depth={depth + 1}
							expanded={expanded}
							key={child.path}
							node={child}
							onCreate={onCreate}
							onOpen={onOpen}
							onToggle={onToggle}
							touch={touch}
						/>
					))}
				</ul>
			) : null}
			{open && !node.database && children.length === 0 ? (
				<p
					className={cn(
						"m-0 flex items-center text-muted-foreground text-xs",
						touch ? "h-9" : "h-7"
					)}
					style={{ paddingLeft: 4 + (depth + 1) * 12 + 28 }}
				>
					No pages inside
				</p>
			) : null}
		</li>
	);
}
