"use client";

import {
	type DraggedBlocks,
	draggedBlocks,
	PAGE_DRAG_TYPE,
} from "@ground/editor/lib/page-drag";
import { FileIcon } from "@ground/editor/react/file-icon";
import { cn } from "@ground/ui/lib/utils";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	FileTextIcon,
	FolderIcon,
	MoreHorizontalIcon,
	PlusIcon,
	Table2Icon,
} from "lucide-react";
import {
	type CSSProperties,
	createContext,
	type DragEvent,
	type MouseEvent,
	type ReactNode,
	useContext,
	useRef,
	useState,
} from "react";
import { FileMenu, fileActions } from "@/components/file-menu";
import { PageIconGlyph } from "@/components/page-icon";
import {
	type MenuAnchor,
	menuPoint,
	PageMenu,
	pointAnchor,
} from "@/components/page-menu";
import { LONG_PRESS_CLASS, longPress } from "@/lib/long-press";
import { canDropAll, type DropPlace } from "@/lib/page-moves";
import { isBranch, type Line } from "@/lib/page-rows";
import type { PagesView } from "@/lib/pages-view";
import { chevronLeft, titleLeft } from "@/lib/tree-lines";
import type { TreeNode, Workspace } from "@/lib/workspace";

/** What a row does when used, the selection and the drag in progress. */
export interface TreeContextValue {
	currentPath: string | null;
	dragging: TreeNode[] | null;
	expanded: ReadonlySet<string>;
	onCreate: (parent: TreeNode | null) => void;
	onDropBlocks: ((target: TreeNode, blocks: DraggedBlocks) => void) | null;
	onDuplicate: (nodes: TreeNode[]) => void;
	onMove: (nodes: TreeNode[], target: TreeNode, place: DropPlace) => void;
	/** Opens "Move to" for `nodes`. */
	onMoveTo: (nodes: TreeNode[]) => void;
	onOpen: (node: TreeNode) => void;
	onRename: (node: TreeNode) => void;
	/** Opens or closes a row; in the list and the grid, goes inside it. */
	onToggle: (path: string) => void;
	onTrash: (nodes: TreeNode[]) => void;
	over: { path: string; place: DropPlace } | null;
	/** Takes a click with Ctrl, Cmd or Shift into the selection; false for a plain click. */
	pick: (node: TreeNode, event: MouseEvent) => boolean;
	selected: ReadonlySet<string>;
	setDragging: (nodes: TreeNode[] | null) => void;
	setOver: (over: { node: TreeNode; place: DropPlace } | null) => void;
	/** Starts dragging `node`: the whole selection when it is part of it. */
	startDrag: (node: TreeNode) => TreeNode[];
	/** The pages an action on `node` takes: the whole selection when it is part of it. */
	targets: (node: TreeNode) => TreeNode[];
	touch: boolean;
	view: PagesView;
	workspace: Workspace;
}

export const TreeContext = createContext<TreeContextValue | null>(null);

export const useTree = (): TreeContextValue => {
	const value = useContext(TreeContext);
	if (!value) {
		throw new Error("A tree row needs its PageTree.");
	}
	return value;
};

/**
 * The page's emoji or image; a database without one shows a table icon, a
 * file its type. With `always`, as in the list and the grid, a page and a
 * folder have one too.
 */
function RowIcon({
	always = false,
	large = false,
	node,
}: {
	always?: boolean;
	large?: boolean;
	node: TreeNode;
}) {
	const size = cn(
		"shrink-0 text-muted-foreground/70",
		large ? "size-6" : "size-3.5"
	);
	if (node.kind === "file") {
		return <FileIcon className={size} path={node.path} />;
	}
	if (node.icon) {
		return (
			<PageIconGlyph
				className={large ? "size-6 text-2xl" : "size-4 text-sm"}
				icon={node.icon}
			/>
		);
	}
	if (node.database) {
		return <Table2Icon className={size} />;
	}
	if (!always) {
		return null;
	}
	const Icon = node.kind === "folder" ? FolderIcon : FileTextIcon;
	return <Icon className={size} />;
}

/** Touch: the chevron keeps its 20 px place in the indent and takes a 40 x 44 px tap area. */
const CHEVRON_TAP =
	"pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-y-3 pointer-coarse:after:-right-2 pointer-coarse:after:-left-3";

/** Touch: the row buttons always show, 32 px, with a 40 x 44 px tap area. */
export const ACTION_TAP =
	"pointer-coarse:relative pointer-coarse:size-8 pointer-coarse:opacity-100 pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-1.5";

export const ROW_BUTTON =
	"flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10";

/** Above, below or onto the row, by where the pointer is on it; left and right of a tile. */
const placeAtPointer = (
	event: DragEvent<HTMLElement>,
	nestable: boolean,
	across: boolean
): DropPlace => {
	const rect = event.currentTarget.getBoundingClientRect();
	const at = across
		? (event.clientX - rect.left) / rect.width
		: (event.clientY - rect.top) / rect.height;
	if (!nestable) {
		return at < 0.5 ? "before" : "after";
	}
	if (at < 0.25) {
		return "before";
	}
	return at > 0.75 ? "after" : "inside";
};

/**
 * Where pages dragged over `node`'s row land, or null where they cannot.
 * `shown` is the row's subpages when they are open: below an open row is
 * above its first subpage.
 */
const dropAt = (
	event: DragEvent<HTMLDivElement>,
	dragging: TreeNode[],
	node: TreeNode,
	shown: TreeNode[],
	across: boolean
): { node: TreeNode; place: DropPlace } | null => {
	let target = node;
	let at = placeAtPointer(event, !node.database, across);
	if (at === "inside" && !canDropAll(dragging, node, "inside")) {
		at = placeAtPointer(event, false, across);
	}
	const [first] = shown;
	if (at === "after" && first) {
		target = first;
		at = "before";
	}
	return canDropAll(dragging, target, at) ? { node: target, place: at } : null;
};

/** One row: 28 px, 36 px in the drawer, 44 px on a touch screen. */
const rowHeight = (touch: boolean): string =>
	cn("pointer-coarse:h-11", touch ? "h-9" : "h-7");

/** A row or a tile in each of its states. */
const rowTone = (state: {
	current: boolean;
	dragged: boolean;
	inside: boolean;
	selected: boolean;
}) =>
	cn(
		"group/row relative rounded-xl hover:bg-sidebar-accent hover:text-foreground has-[:focus-visible]:bg-sidebar-accent has-[:focus-visible]:text-foreground",
		LONG_PRESS_CLASS,
		state.current
			? "bg-sidebar-accent font-medium text-foreground"
			: "text-muted-foreground",
		state.selected &&
			"bg-selection text-foreground hover:bg-selection has-[:focus-visible]:bg-selection",
		state.inside && "bg-brand/12 text-foreground hover:bg-brand/12",
		state.dragged && "opacity-50"
	);

/** A drag image that says how many pages move, for a drag of several. */
const countImage = (event: DragEvent<HTMLElement>, count: number) => {
	const image = document.createElement("div");
	image.textContent = `${count} pages`;
	image.className =
		"fixed -top-20 left-0 rounded-full bg-foreground px-3 py-1 font-medium text-background text-sm";
	document.body.append(image);
	event.dataTransfer.setDragImage(image, 12, 12);
	setTimeout(() => image.remove(), 0);
};

/** What every look of a page, file or folder shares: opening, selecting, dragging and its menu. */
function useRow(node: TreeNode) {
	const tree = useTree();
	const { dragging, expanded, over, touch } = tree;
	const across = tree.view === "grid";
	const [menu, setMenu] = useState<{
		anchor: MenuAnchor;
		nodes: TreeNode[];
	} | null>(null);
	const open = expanded.has(node.path);
	const current = node.path === tree.currentPath;
	// A database's rows show in its grid, not here.
	const children = node.database ? [] : node.children;
	const page = node.kind === "page";
	const file = node.kind === "file";
	// A file in the phone app has nothing to offer, so it has no menu.
	const actions =
		page || (file && fileActions(tree.workspace, node.path).length > 0);
	const place = over?.path === node.path ? over.place : null;

	// Blocks from the open page go to the end of another page; a database's
	// rows are its children, so it takes none.
	const takesBlocks =
		page && !node.database && !current && tree.onDropBlocks !== null;

	const onDragOver = (event: DragEvent<HTMLDivElement>) => {
		if (!dragging) {
			if (takesBlocks && draggedBlocks()) {
				event.preventDefault();
				// The editor's drag and drop listens on the window and would turn this down.
				event.stopPropagation();
				event.dataTransfer.dropEffect = "move";
				tree.setOver({ node, place: "inside" });
			} else {
				tree.setOver(null);
			}
			return;
		}
		const drop = dropAt(event, dragging, node, open ? children : [], across);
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
		if (!dragging) {
			const blocks = takesBlocks ? draggedBlocks() : null;
			if (blocks && tree.onDropBlocks) {
				event.preventDefault();
				event.stopPropagation();
				tree.setOver(null);
				tree.onDropBlocks(node, blocks);
			}
			return;
		}
		if (!over) {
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

	// A right-click outside the selection is about this row alone.
	const openMenuAt = (anchor: MenuAnchor) =>
		setMenu({ anchor, nodes: page ? tree.startDrag(node) : [node] });
	const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
		event.preventDefault();
		if (file && !actions) {
			return;
		}
		openMenuAt(menuPoint(event));
	};
	const hold =
		file && !actions ? {} : longPress((x, y) => openMenuAt(pointAnchor(x, y)));

	const onDragStart = (event: DragEvent<HTMLDivElement>) => {
		event.stopPropagation();
		const moving = tree.startDrag(node);
		// Move in the sidebar, link in the page.
		event.dataTransfer.effectAllowed = "linkMove";
		event.dataTransfer.setData(
			PAGE_DRAG_TYPE,
			moving.map((entry) => entry.path).join("\n")
		);
		if (moving.length > 1) {
			countImage(event, moving.length);
		}
		tree.setDragging(moving);
	};

	return {
		menu: menu ? (
			<RowMenu
				anchor={menu.anchor}
				node={node}
				nodes={menu.nodes}
				onClose={() => setMenu(null)}
			/>
		) : null,
		more: actions ? (
			<MoreButton
				menuOpen={menu !== null}
				node={node}
				onMenu={(anchor) => setMenu({ anchor, nodes: tree.targets(node) })}
			/>
		) : null,
		onClick: (event: MouseEvent) => {
			if (tree.pick(node, event)) {
				return;
			}
			if (page || file) {
				tree.onOpen(node);
			} else {
				tree.onToggle(node.path);
			}
		},
		open,
		place,
		rowProps: {
			...hold,
			draggable: page && !touch,
			onContextMenu,
			onDragEnd: () => {
				tree.setDragging(null);
				tree.setOver(null);
			},
			onDragEnter: (event: DragEvent<HTMLDivElement>) => {
				if (dragging) {
					event.stopPropagation();
				}
			},
			onDragOver,
			onDragStart,
			onDrop,
		},
		tone: rowTone({
			current,
			dragged: dragging?.some((entry) => entry.path === node.path) ?? false,
			inside: place === "inside",
			selected: tree.selected.has(node.path),
		}),
		tree,
	};
}

/** A row of the tree: its chevron, its title and, on hover, its menu and a new page inside. */
export function TreeRow({
	line,
	style,
}: {
	line: Line;
	/** Its place in a long list. */
	style?: CSSProperties;
}) {
	const { chevron, depth, node } = line;
	const { menu, more, onClick, open, place, rowProps, tone, tree } =
		useRow(node);
	return (
		<li
			aria-level={depth + 1}
			className={style && "absolute inset-x-0"}
			data-tree-path={node.path}
			style={style}
		>
			{/* biome-ignore lint/a11y: the row's buttons are the keyboard path; drag, right-click and a long press add to them */}
			<div
				{...rowProps}
				className={cn(
					tone,
					rowHeight(tree.touch),
					"flex items-center gap-2 pr-1 text-sm"
				)}
				style={{ paddingLeft: chevronLeft(depth) }}
			>
				<button
					aria-expanded={open}
					aria-label={open ? `Collapse ${node.title}` : `Expand ${node.title}`}
					className={cn(ROW_BUTTON, CHEVRON_TAP, !chevron && "invisible")}
					onClick={() => tree.onToggle(node.path)}
					tabIndex={-1}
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
					data-row-main
					onClick={onClick}
					type="button"
				>
					<RowIcon node={node} />
					<span className="truncate">{node.title}</span>
				</button>
				{more}
				<AddButton node={node} />
				<DropLine left={titleLeft(depth)} place={place} />
			</div>
			{menu}
		</li>
	);
}

/** A row of the list: an icon, the title, and how much is inside, which goes there. */
export function ListRow({
	node,
	style,
}: {
	node: TreeNode;
	style?: CSSProperties;
}) {
	const { menu, more, onClick, place, rowProps, tone, tree } = useRow(node);
	return (
		<li
			className={style && "absolute inset-x-0"}
			data-tree-path={node.path}
			style={style}
		>
			{/* biome-ignore lint/a11y: the row's buttons are the keyboard path; drag, right-click and a long press add to them */}
			<div
				{...rowProps}
				className={cn(
					tone,
					rowHeight(tree.touch),
					"flex items-center gap-1 pr-1 pl-2 text-sm"
				)}
			>
				<button
					className="flex h-full min-w-0 flex-1 items-center gap-2 text-left outline-none"
					data-row-main
					onClick={onClick}
					type="button"
				>
					<span className="flex size-4 shrink-0 items-center justify-center">
						<RowIcon always node={node} />
					</span>
					<span className="truncate">{node.title}</span>
				</button>
				{more}
				<InsideButton node={node} />
				<DropLine left={8} place={place} />
			</div>
			{menu}
		</li>
	);
}

/** A tile of the grid: a large icon over the title. */
export function GridTile({
	node,
	style,
}: {
	node: TreeNode;
	style?: CSSProperties;
}) {
	const { menu, more, onClick, place, rowProps, tone } = useRow(node);
	return (
		<li
			className={cn("min-w-0 p-0.5", style && "absolute")}
			data-tree-path={node.path}
			style={style}
		>
			{/* biome-ignore lint/a11y: the tile's buttons are the keyboard path; drag, right-click and a long press add to them */}
			<div
				{...rowProps}
				className={cn(tone, "h-24 pointer-coarse:h-28 text-xs")}
			>
				<button
					className="flex size-full flex-col items-center gap-1.5 px-2 pt-6 pointer-coarse:pt-9 text-center outline-none"
					data-row-main
					onClick={onClick}
					title={node.title}
					type="button"
				>
					<RowIcon always large node={node} />
					<span className="line-clamp-2 w-full break-words leading-4">
						{node.title}
					</span>
				</button>
				<span className="absolute top-1 left-1 flex">
					<InsideButton node={node} />
				</span>
				<span className="absolute top-1 right-1 flex">{more}</span>
				<DropLine across place={place} />
			</div>
			{menu}
		</li>
	);
}

/**
 * The top of the list and the grid once inside a page or folder: its name,
 * which goes back up, its menu and a new page inside. Pages dropped on it
 * move out, to just below it.
 */
export function LevelRow({
	node,
	onUp,
	upTo,
}: {
	node: TreeNode;
	onUp: () => void;
	/** The title of the level above, or null for the top. */
	upTo: string | null;
}) {
	const tree = useTree();
	const { dragging, over, touch } = tree;
	const [menu, setMenu] = useState<MenuAnchor | null>(null);
	const inside = over?.path === node.path;
	return (
		<div
			className={cn(
				"sticky top-0 z-10 pb-1",
				touch ? "bg-popover" : "bg-inherit"
			)}
		>
			{/* biome-ignore lint/a11y: its buttons are the keyboard path; drag, right-click and a long press add to them */}
			<div
				{...longPress((x, y) => setMenu(pointAnchor(x, y)))}
				className={cn(
					rowTone({ current: false, dragged: false, inside, selected: false }),
					rowHeight(touch),
					"flex items-center pr-1 text-sm"
				)}
				onContextMenu={(event) => {
					event.preventDefault();
					setMenu(menuPoint(event));
				}}
				onDragOver={(event) => {
					if (!(dragging && canDropAll(dragging, node, "after"))) {
						tree.setOver(null);
						return;
					}
					event.preventDefault();
					event.stopPropagation();
					event.dataTransfer.dropEffect = "move";
					tree.setOver({ node, place: "after" });
				}}
				onDrop={(event) => {
					if (!(dragging && inside)) {
						return;
					}
					event.preventDefault();
					event.stopPropagation();
					tree.setDragging(null);
					tree.setOver(null);
					tree.onMove(dragging, node, "after");
				}}
			>
				<button
					aria-label={`Back to ${upTo ?? "all pages"}`}
					className="flex h-full min-w-0 flex-1 items-center gap-2 pl-2 text-left font-medium text-foreground outline-none"
					data-level-up
					onClick={onUp}
					type="button"
				>
					<ChevronLeftIcon className="size-4 shrink-0 text-muted-foreground" />
					<span className="truncate">{node.title}</span>
				</button>
				<MoreButton menuOpen={menu !== null} node={node} onMenu={setMenu} />
				<AddButton node={node} />
			</div>
			{menu ? (
				<RowMenu
					anchor={menu}
					node={node}
					nodes={[node]}
					onClose={() => setMenu(null)}
				/>
			) : null}
		</div>
	);
}

/** Shown on hover, and always on touch. */
export const onHover = (touch: boolean) =>
	touch
		? null
		: "opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100";

function MoreButton({
	menuOpen,
	node,
	onMenu,
}: {
	menuOpen: boolean;
	node: TreeNode;
	onMenu: (anchor: MenuAnchor) => void;
}) {
	const { touch } = useTree();
	const moreRef = useRef<HTMLButtonElement | null>(null);
	return (
		<button
			aria-label={`More for ${node.title}`}
			className={cn(
				ROW_BUTTON,
				ACTION_TAP,
				menuOpen ? "bg-foreground/10" : onHover(touch)
			)}
			onClick={() => onMenu(moreRef)}
			ref={moreRef}
			type="button"
		>
			<MoreHorizontalIcon className="size-3.5" />
		</button>
	);
}

/** A new page inside, or a new row in a database. */
function AddButton({ node }: { node: TreeNode }) {
	const { onCreate, touch } = useTree();
	return node.kind === "file" ? null : (
		<button
			aria-label={`New ${node.database ? "row" : "page"} in ${node.title}`}
			className={cn(ROW_BUTTON, ACTION_TAP, onHover(touch))}
			onClick={() => onCreate(node)}
			type="button"
		>
			<PlusIcon className="size-3.5" />
		</button>
	);
}

/** How many pages and files are inside; it opens them in the list and the grid. */
function InsideButton({ node }: { node: TreeNode }) {
	const { onToggle } = useTree();
	const count = node.children.length;
	return isBranch(node) ? (
		<button
			aria-label={`Show what is inside ${node.title}`}
			className={cn(
				ROW_BUTTON,
				ACTION_TAP,
				"w-auto pointer-coarse:w-auto gap-0.5 pr-0.5 pl-1.5 text-xs tabular-nums"
			)}
			onClick={() => onToggle(node.path)}
			type="button"
		>
			{count > 0 ? count : null}
			<ChevronRightIcon className="size-3.5" />
		</button>
	) : null;
}

/** The line between rows, or beside a tile, where a dragged page lands. */
function DropLine({
	across = false,
	left,
	place,
}: {
	across?: boolean;
	left?: number;
	place: DropPlace | null;
}) {
	if (!(place === "before" || place === "after")) {
		return null;
	}
	const [start, end] = across
		? ["-left-[3px]", "-right-[3px]"]
		: ["-top-px", "-bottom-px"];
	return (
		<div
			className={cn(
				"pointer-events-none absolute rounded-full bg-drop-line",
				across ? "inset-y-1 w-0.5" : "right-1 h-0.5",
				place === "before" ? start : end
			)}
			style={{ left }}
		/>
	);
}

/** The line under an open row, or in an open level, without pages. */
export function NothingInside({ left }: { left: number }): ReactNode {
	const { touch } = useTree();
	return (
		<p
			className={cn(
				"m-0 flex items-center text-muted-foreground text-xs",
				rowHeight(touch)
			)}
			style={{ paddingLeft: left }}
		>
			No pages inside
		</p>
	);
}

/** The row's `...` menu, also on right-click; a folder offers a new page, a file its own app. */
function RowMenu({
	anchor,
	node,
	nodes,
	onClose,
}: {
	anchor: MenuAnchor;
	node: TreeNode;
	/** The pages it acts on: the row's, or the whole selection. */
	nodes: TreeNode[];
	onClose: () => void;
}) {
	const tree = useTree();
	if (node.kind === "file") {
		return (
			<FileMenu
				anchor={anchor}
				onClose={onClose}
				path={node.path}
				workspace={tree.workspace}
			/>
		);
	}
	if (node.kind !== "page") {
		return (
			<PageMenu
				anchor={anchor}
				onClose={onClose}
				onCreate={() => tree.onCreate(node)}
			/>
		);
	}
	return (
		<PageMenu
			anchor={anchor}
			count={nodes.length}
			database={Boolean(node.database)}
			onClose={onClose}
			onCreate={() => tree.onCreate(node)}
			onDuplicate={() => tree.onDuplicate(nodes)}
			onMoveTo={() => tree.onMoveTo(nodes)}
			onRename={() => tree.onRename(node)}
			onTrash={() => tree.onTrash(nodes)}
			shortcuts
		/>
	);
}
