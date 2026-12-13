"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import {
	ChevronRightIcon,
	CopyIcon,
	MoreHorizontalIcon,
	PencilIcon,
	PlusIcon,
	Table2Icon,
	Trash2Icon,
} from "lucide-react";
import {
	createContext,
	type DragEvent,
	type MouseEvent,
	type RefObject,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { PageIconGlyph } from "@/components/page-icon";
import { canDrop, type DropPlace } from "@/lib/page-moves";
import type { TreeNode } from "@/lib/workspace";

/** What a row does when used, and the drag in progress. */
interface TreeContextValue {
	currentPath: string | null;
	dragging: TreeNode | null;
	expanded: ReadonlySet<string>;
	onCreate: (parent: TreeNode) => void;
	onDuplicate: (node: TreeNode) => void;
	onMove: (node: TreeNode, target: TreeNode, place: DropPlace) => void;
	onOpen: (node: TreeNode) => void;
	onRename: (node: TreeNode) => void;
	onToggle: (path: string) => void;
	onTrash: (node: TreeNode) => void;
	over: { path: string; place: DropPlace } | null;
	setDragging: (node: TreeNode | null) => void;
	setOver: (over: { node: TreeNode; place: DropPlace } | null) => void;
	touch: boolean;
}

const TreeContext = createContext<TreeContextValue | null>(null);

const useTree = (): TreeContextValue => {
	const value = useContext(TreeContext);
	if (!value) {
		throw new Error("A tree row needs its PageTree.");
	}
	return value;
};

/** The drag's own type, so the editor and other apps leave it alone. */
const PAGE_TYPE = "application/x-ground-page";

/** A collapsed page opens after a dragged page rests on it this long (docs/design/app-ui.md). */
const EXPAND_DELAY = 600;

/** Pages and folders, as the sidebar lists them (docs/design/app-ui.md, Sidebar). */
export function PageTree({
	currentPath,
	expanded,
	nodes,
	onCreate,
	onDuplicate,
	onMove,
	onOpen,
	onRename,
	onToggle,
	onTrash,
	touch,
}: {
	currentPath: string | null;
	expanded: ReadonlySet<string>;
	nodes: TreeNode[];
	onCreate: (parent: TreeNode) => void;
	onDuplicate: (node: TreeNode) => void;
	/** A page dragged above, below or onto another row. */
	onMove: (node: TreeNode, target: TreeNode, place: DropPlace) => void;
	onOpen: (node: TreeNode) => void;
	onRename: (node: TreeNode) => void;
	onToggle: (path: string) => void;
	onTrash: (node: TreeNode) => void;
	/** Taller rows and always-visible buttons for phones. */
	touch: boolean;
}) {
	const [dragging, setDragging] = useState<TreeNode | null>(null);
	const [over, setOverState] = useState<{
		node: TreeNode;
		place: DropPlace;
	} | null>(null);
	const expandTimer = useRef<{
		path: string;
		timer: ReturnType<typeof setTimeout>;
	} | null>(null);

	// A collapsed row held under the drag opens, so the page can go deeper.
	useEffect(() => {
		const path =
			over?.place === "inside" && !expanded.has(over.node.path)
				? over.node.path
				: null;
		if (expandTimer.current?.path === path) {
			return;
		}
		if (expandTimer.current) {
			clearTimeout(expandTimer.current.timer);
			expandTimer.current = null;
		}
		if (path) {
			expandTimer.current = {
				path,
				timer: setTimeout(() => {
					expandTimer.current = null;
					onToggle(path);
				}, EXPAND_DELAY),
			};
		}
	}, [over, expanded, onToggle]);

	useEffect(
		() => () => {
			if (expandTimer.current) {
				clearTimeout(expandTimer.current.timer);
			}
		},
		[]
	);

	const context = useMemo<TreeContextValue>(
		() => ({
			currentPath,
			dragging,
			expanded,
			onCreate,
			onDuplicate,
			onMove,
			onOpen,
			onRename,
			onToggle,
			onTrash,
			over: over ? { path: over.node.path, place: over.place } : null,
			setDragging,
			setOver: (next) =>
				setOverState((old) =>
					old?.node.path === next?.node.path && old?.place === next?.place
						? old
						: next
				),
			touch,
		}),
		[
			currentPath,
			dragging,
			expanded,
			onCreate,
			onDuplicate,
			onMove,
			onOpen,
			onRename,
			onToggle,
			onTrash,
			over,
			touch,
		]
	);

	return (
		<TreeContext.Provider value={context}>
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: clears the drop line when a drag leaves the tree; rows handle the rest */}
			<ul
				className="m-0 list-none p-0"
				onDragLeave={(event) => {
					const next = event.relatedTarget as Node | null;
					if (!(next && event.currentTarget.contains(next))) {
						setOverState(null);
					}
				}}
			>
				{nodes.map((node) => (
					<TreeRow depth={0} key={node.path} node={node} />
				))}
			</ul>
		</TreeContext.Provider>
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
		: "opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:invisible";
}

/** The page's emoji or image; a database without one shows a table icon. */
function RowIcon({ node }: { node: TreeNode }) {
	if (node.icon) {
		return <PageIconGlyph className="size-4 text-sm" icon={node.icon} />;
	}
	return node.database ? (
		<Table2Icon className="size-3.5 shrink-0 text-muted-foreground/70" />
	) : null;
}

/** Touch: the chevron keeps its 20 px place in the indent and takes a 40 x 44 px tap area. */
const CHEVRON_TAP =
	"pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-y-3 pointer-coarse:after:-right-2 pointer-coarse:after:-left-3";

/** Touch: the row buttons always show, 32 px, with a 40 x 44 px tap area. */
const ACTION_TAP =
	"pointer-coarse:relative pointer-coarse:size-8 pointer-coarse:opacity-100 pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-1.5";

const ROW_BUTTON =
	"flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10";

/** Above, below or onto the row, by where the pointer is on it. */
const placeAtPointer = (
	event: DragEvent<HTMLElement>,
	nestable: boolean
): DropPlace => {
	const rect = event.currentTarget.getBoundingClientRect();
	const y = (event.clientY - rect.top) / rect.height;
	if (!nestable) {
		return y < 0.5 ? "before" : "after";
	}
	if (y < 0.25) {
		return "before";
	}
	return y > 0.75 ? "after" : "inside";
};

/**
 * Where a page dragged over `node`'s row lands, or null where it cannot.
 * `shown` is the row's subpages when they are open: below an open row is
 * above its first subpage.
 */
const dropAt = (
	event: DragEvent<HTMLDivElement>,
	dragging: TreeNode,
	node: TreeNode,
	shown: TreeNode[]
): { node: TreeNode; place: DropPlace } | null => {
	let target = node;
	let at = placeAtPointer(event, !node.database);
	if (at === "inside" && !canDrop(dragging, node, "inside")) {
		at = placeAtPointer(event, false);
	}
	const [first] = shown;
	if (at === "after" && first) {
		target = first;
		at = "before";
	}
	return canDrop(dragging, target, at) ? { node: target, place: at } : null;
};

const rowClass = (state: {
	current: boolean;
	dragged: boolean;
	inside: boolean;
	touch: boolean;
}) =>
	cn(
		"group/row relative flex items-center gap-2 rounded-xl pr-1 text-sm hover:bg-sidebar-accent hover:text-foreground has-[:focus-visible]:bg-sidebar-accent has-[:focus-visible]:text-foreground",
		state.touch ? "h-9" : "h-7",
		"pointer-coarse:h-11",
		state.current
			? "bg-sidebar-accent font-medium text-foreground"
			: "text-muted-foreground",
		state.inside && "bg-brand/12 text-foreground hover:bg-brand/12",
		state.dragged && "opacity-50"
	);

/** A point for a menu opened with a right-click. */
const pointAnchor = (x: number, y: number) => ({
	getBoundingClientRect: () => DOMRect.fromRect({ height: 0, width: 0, x, y }),
});

type MenuAnchor =
	| RefObject<HTMLButtonElement | null>
	| ReturnType<typeof pointAnchor>;

function TreeRow({ depth, node }: { depth: number; node: TreeNode }) {
	const tree = useTree();
	const { dragging, expanded, over, touch } = tree;
	const [menu, setMenu] = useState<MenuAnchor | null>(null);
	const moreRef = useRef<HTMLButtonElement | null>(null);
	const open = expanded.has(node.path);
	const current = node.path === tree.currentPath;
	// A folder or a page with pages inside keeps its chevron in view, so the
	// tree reads without an icon on every row.
	// A database's rows show in its grid, not here.
	const children = node.database ? [] : node.children;
	const branch = node.kind === "folder" || children.length > 0;
	const page = node.kind === "page";
	const place = over?.path === node.path ? over.place : null;

	const onDragOver = (event: DragEvent<HTMLDivElement>) => {
		if (!dragging) {
			return;
		}
		const drop = dropAt(event, dragging, node, open ? children : []);
		tree.setOver(drop);
		if (!drop) {
			return;
		}
		event.preventDefault();
		// The editor's own drag and drop listens on the window; this drag is not its.
		event.stopPropagation();
		event.dataTransfer.dropEffect = "move";
	};

	const onDrop = (event: DragEvent<HTMLDivElement>) => {
		if (!(dragging && over)) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const target = [node, ...children].find(
			(entry) => entry.path === over.path
		);
		tree.setDragging(null);
		tree.setOver(null);
		if (target) {
			tree.onMove(dragging, target, over.place);
		}
	};

	const onContextMenu = (event: MouseEvent) => {
		event.preventDefault();
		setMenu(pointAnchor(event.clientX, event.clientY));
	};

	return (
		<li>
			{/* biome-ignore lint/a11y: the row's buttons are the keyboard path; drag and right-click add to them */}
			<div
				className={rowClass({
					current,
					dragged: dragging?.path === node.path,
					inside: place === "inside",
					touch,
				})}
				draggable={page && !touch}
				onContextMenu={page ? onContextMenu : undefined}
				onDragEnd={() => {
					tree.setDragging(null);
					tree.setOver(null);
				}}
				onDragEnter={(event) => {
					if (dragging) {
						event.stopPropagation();
					}
				}}
				onDragOver={onDragOver}
				onDragStart={(event) => {
					event.stopPropagation();
					event.dataTransfer.effectAllowed = "move";
					event.dataTransfer.setData(PAGE_TYPE, node.path);
					tree.setDragging(node);
				}}
				onDrop={onDrop}
				style={{ paddingLeft: 4 + depth * 12 }}
			>
				<button
					aria-expanded={open}
					aria-label={open ? `Collapse ${node.title}` : `Expand ${node.title}`}
					className={cn(
						ROW_BUTTON,
						CHEVRON_TAP,
						chevronVisibility(node, branch || open, touch)
					)}
					onClick={() => tree.onToggle(node.path)}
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
					onClick={() => (page ? tree.onOpen(node) : tree.onToggle(node.path))}
					type="button"
				>
					<RowIcon node={node} />
					<span className="truncate">{node.title}</span>
				</button>
				{page ? (
					<button
						aria-label={`More for ${node.title}`}
						className={cn(
							ROW_BUTTON,
							ACTION_TAP,
							!(touch || menu) &&
								"opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100",
							menu && "bg-foreground/10"
						)}
						onClick={() => setMenu(moreRef)}
						ref={moreRef}
						type="button"
					>
						<MoreHorizontalIcon className="size-3.5" />
					</button>
				) : null}
				<button
					aria-label={`New ${node.database ? "row" : "page"} in ${node.title}`}
					className={cn(
						ROW_BUTTON,
						ACTION_TAP,
						!touch &&
							"opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
					)}
					onClick={() => tree.onCreate(node)}
					type="button"
				>
					<PlusIcon className="size-3.5" />
				</button>
				<DropLine depth={depth} place={place} />
			</div>
			{menu ? (
				<RowMenu anchor={menu} node={node} onClose={() => setMenu(null)} />
			) : null}
			{open ? <RowChildren depth={depth} node={node} /> : null}
		</li>
	);
}

/** The line between rows where a dragged page lands. */
function DropLine({
	depth,
	place,
}: {
	depth: number;
	place: DropPlace | null;
}) {
	if (!(place === "before" || place === "after")) {
		return null;
	}
	return (
		<div
			className={cn(
				"pointer-events-none absolute right-1 h-0.5 rounded-full bg-drop-line",
				place === "before" ? "-top-px" : "-bottom-px"
			)}
			style={{ left: 4 + depth * 12 + 28 }}
		/>
	);
}

/** An open row's subpages, or a line saying it has none. */
function RowChildren({ depth, node }: { depth: number; node: TreeNode }) {
	const { touch } = useTree();
	if (node.database) {
		return null;
	}
	if (node.children.length === 0) {
		return (
			<p
				className={cn(
					"m-0 flex items-center text-muted-foreground text-xs",
					touch ? "h-9" : "h-7"
				)}
				style={{ paddingLeft: 4 + (depth + 1) * 12 + 28 }}
			>
				No pages inside
			</p>
		);
	}
	return (
		<ul className="m-0 list-none p-0">
			{node.children.map((child) => (
				<TreeRow depth={depth + 1} key={child.path} node={child} />
			))}
		</ul>
	);
}

/** The row's `...` menu, also on right-click. */
function RowMenu({
	anchor,
	node,
	onClose,
}: {
	anchor: MenuAnchor;
	node: TreeNode;
	onClose: () => void;
}) {
	const tree = useTree();
	const run = (action: (node: TreeNode) => void) => () => {
		onClose();
		action(node);
	};
	return (
		<DropdownMenu
			defaultOpen
			modal={false}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
		>
			<DropdownMenuContent anchor={anchor} className="w-48">
				<DropdownMenuItem onClick={run(tree.onRename)}>
					<PencilIcon />
					Rename
				</DropdownMenuItem>
				<DropdownMenuItem onClick={run(tree.onDuplicate)}>
					<CopyIcon />
					Duplicate
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={run(tree.onTrash)} variant="destructive">
					<Trash2Icon />
					Move to trash
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
