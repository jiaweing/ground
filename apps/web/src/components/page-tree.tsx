"use client";

import { FileIcon } from "@ground/editor/react/file-icon";
import {
	type DraggedBlocks,
	draggedBlocks,
	PAGE_DRAG_TYPE,
} from "@ground/editor/react/page-drag";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import {
	ChevronRightIcon,
	CopyIcon,
	FolderInputIcon,
	MoreHorizontalIcon,
	PencilIcon,
	PlusIcon,
	Table2Icon,
	Trash2Icon,
} from "lucide-react";
import {
	createContext,
	type DragEvent,
	type KeyboardEvent,
	type MouseEvent,
	type RefObject,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { FileMenu, fileActions } from "@/components/file-menu";
import { MovePicker } from "@/components/move-picker";
import { PageIconGlyph } from "@/components/page-icon";
import { LONG_PRESS_CLASS, longPress } from "@/lib/long-press";
import { canDropAll, type DropPlace, outermost } from "@/lib/page-moves";
import type { TreeNode, Workspace } from "@/lib/workspace";

/** A row as the sidebar shows it, with its depth and the row it sits under. */
interface Row {
	depth: number;
	node: TreeNode;
	parent: string | null;
}

/** Rows in the order the sidebar shows them: open pages and folders show what is inside. */
const visibleRows = (
	nodes: TreeNode[],
	expanded: ReadonlySet<string>,
	depth = 0,
	parent: string | null = null,
	rows: Row[] = []
): Row[] => {
	for (const node of nodes) {
		rows.push({ depth, node, parent });
		if (!node.database && expanded.has(node.path)) {
			visibleRows(node.children, expanded, depth + 1, node.path, rows);
		}
	}
	return rows;
};

/** A row, or with `empty` the line that says a row has nothing inside. */
interface Line extends Row {
	empty?: boolean;
}

/** The rows with those lines between them. */
const linesOf = (rows: Row[], expanded: ReadonlySet<string>): Line[] =>
	rows.flatMap((row) =>
		isEmptyOpen(row.node, expanded) ? [row, { ...row, empty: true }] : [row]
	);

const isEmptyOpen = (node: TreeNode, expanded: ReadonlySet<string>): boolean =>
	!node.database && node.children.length === 0 && expanded.has(node.path);

/** Every page, file and folder, in tree order, open or not. */
const allNodes = (nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] => {
	for (const node of nodes) {
		out.push(node);
		allNodes(node.children, out);
	}
	return out;
};

/** The pages from row `from` to row `to`, both included. */
const rangeOf = (rows: Row[], from: string, to: string): string[] => {
	const end = rows.findIndex((row) => row.node.path === to);
	const found = rows.findIndex((row) => row.node.path === from);
	const start = found === -1 ? end : found;
	return rows
		.slice(Math.min(start, end), Math.max(start, end) + 1)
		.filter((row) => row.node.kind === "page")
		.map((row) => row.node.path);
};

const isMac = (): boolean =>
	typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** The selected pages and the row a Shift range starts from. */
interface Selection {
	anchor: string | null;
	paths: ReadonlySet<string>;
}

/**
 * The selection after a click with Shift (a range) or with Ctrl, Cmd on a
 * Mac (one page in or out), or null for a plain click. The open page counts
 * as picked when nothing else is, as it shows so.
 */
const pickedSelection = (
	node: TreeNode,
	event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
	selection: Selection,
	rows: Row[],
	open: TreeNode | undefined
): Selection | null => {
	if (event.shiftKey) {
		const from = selection.anchor ?? open?.path ?? node.path;
		return { anchor: from, paths: new Set(rangeOf(rows, from, node.path)) };
	}
	// Ctrl click on a Mac is a right-click.
	if (!(isMac() ? event.metaKey : event.ctrlKey || event.metaKey)) {
		return null;
	}
	const paths = new Set(selection.paths);
	if (paths.size === 0 && open?.kind === "page" && open !== node) {
		paths.add(open.path);
	}
	if (paths.has(node.path)) {
		paths.delete(node.path);
	} else {
		paths.add(node.path);
	}
	return { anchor: node.path, paths };
};

/** Where Up, Down, Home and End go from row `index`. */
const STEPS: Record<string, (rows: Row[], index: number) => Row | undefined> = {
	ArrowDown: (rows, index) => rows[index + 1],
	ArrowUp: (rows, index) => rows[index - 1],
	End: (rows) => rows.at(-1),
	Home: (rows) => rows[0],
};

/** Keys shown in the menus, as each system writes them. */
const keys = () =>
	isMac()
		? { duplicate: "⌘D", rename: "F2", trash: "⌫" }
		: { duplicate: "Ctrl+D", rename: "F2", trash: "Del" };

/** A point for a menu opened with a right-click. */
export const pointAnchor = (x: number, y: number) => ({
	getBoundingClientRect: () => DOMRect.fromRect({ height: 0, width: 0, x, y }),
});

export type MenuAnchor =
	| RefObject<HTMLButtonElement | null>
	| ReturnType<typeof pointAnchor>;

/**
 * Where a context menu opens: at the pointer, or below the element when the
 * keyboard opened it (Shift F10, the menu key).
 */
const menuPoint = (event: MouseEvent<HTMLElement>) => {
	if (event.clientX === 0 && event.clientY === 0) {
		const rect = event.currentTarget.getBoundingClientRect();
		return pointAnchor(rect.left + 24, rect.bottom);
	}
	return pointAnchor(event.clientX, event.clientY);
};

/** What a row does when used, the selection and the drag in progress. */
interface TreeContextValue {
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
	workspace: Workspace;
}

const TreeContext = createContext<TreeContextValue | null>(null);

const useTree = (): TreeContextValue => {
	const value = useContext(TreeContext);
	if (!value) {
		throw new Error("A tree row needs its PageTree.");
	}
	return value;
};

/** A collapsed page opens after a dragged page rests on it this long (docs/design/app-ui.md). */
const EXPAND_DELAY = 600;

/** A longer list only draws the rows in view, so it opens and scrolls at once. */
const LONG_LIST = 300;
/** Rows drawn above and below the ones in view. */
const ROWS_AROUND = 12;

const NO_SELECTION: ReadonlySet<string> = new Set();

/**
 * Pages, files and folders, as the sidebar lists them (docs/design/app-ui.md,
 * Sidebar). As in the editor: Ctrl or Cmd click and Shift click select
 * several pages, the arrow keys move between rows, and the selection drags,
 * copies and goes to the trash together.
 */
export function PageTree({
	currentPath,
	expanded,
	nodes,
	onCreate,
	onDropBlocks,
	onDuplicate,
	onMove,
	onOpen,
	onRename,
	onToggle,
	onTrash,
	touch,
	workspace,
}: {
	currentPath: string | null;
	expanded: ReadonlySet<string>;
	nodes: TreeNode[];
	/** A new page in `parent`, or at the top for null. */
	onCreate: (parent: TreeNode | null) => void;
	/** Blocks dragged from the page onto another page's row. */
	onDropBlocks?: (target: TreeNode, blocks: DraggedBlocks) => void;
	onDuplicate: (nodes: TreeNode[]) => void;
	/** Pages dragged above, below or onto another row. */
	onMove: (nodes: TreeNode[], target: TreeNode, place: DropPlace) => void;
	onOpen: (node: TreeNode) => void;
	onRename: (node: TreeNode) => void;
	onToggle: (path: string) => void;
	onTrash: (nodes: TreeNode[]) => void;
	/** Taller rows and always-visible buttons for phones. */
	touch: boolean;
	workspace: Workspace;
}) {
	const [dragging, setDragging] = useState<TreeNode[] | null>(null);
	const [over, setOverState] = useState<{
		node: TreeNode;
		place: DropPlace;
	} | null>(null);
	const [endOver, setEndOver] = useState(false);
	const [endMenu, setEndMenu] = useState<MenuAnchor | null>(null);
	// The pages stay after "Move to" closes, for its closing slide.
	const [moving, setMoving] = useState<TreeNode[]>([]);
	const [picking, setPicking] = useState(false);
	const [selection, setSelection] = useState<Selection>({
		anchor: null,
		paths: NO_SELECTION,
	});
	/** A row a long list keeps while it is out of view: the focused or dragged one. */
	const [kept, setKept] = useState<string | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const expandTimer = useRef<{
		path: string;
		timer: ReturnType<typeof setTimeout>;
	} | null>(null);

	const rows = useMemo(() => visibleRows(nodes, expanded), [nodes, expanded]);
	const ordered = useMemo(() => allNodes(nodes), [nodes]);
	// Pages moved, renamed or trashed leave the selection.
	const selected = useMemo(() => {
		if (selection.paths.size === 0) {
			return NO_SELECTION;
		}
		return new Set(
			ordered
				.filter((node) => selection.paths.has(node.path))
				.map((node) => node.path)
		);
	}, [ordered, selection.paths]);

	// A click elsewhere in the app ends the selection; its menu does not.
	useEffect(() => {
		if (selected.size === 0) {
			return;
		}
		const onDown = (event: PointerEvent) => {
			const target = event.target as Element | null;
			if (
				target &&
				!rootRef.current?.contains(target) &&
				!target.closest('[role="menu"]')
			) {
				setSelection({ anchor: null, paths: NO_SELECTION });
			}
		};
		document.addEventListener("pointerdown", onDown, true);
		return () => document.removeEventListener("pointerdown", onDown, true);
	}, [selected]);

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

	const clear = () => setSelection({ anchor: null, paths: NO_SELECTION });

	const context = useMemo<TreeContextValue>(() => {
		const targets = (node: TreeNode): TreeNode[] =>
			selected.has(node.path)
				? outermost(ordered.filter((entry) => selected.has(entry.path)))
				: [node];
		const done =
			<T,>(action: (value: T) => void) =>
			(value: T) => {
				setSelection({ anchor: null, paths: NO_SELECTION });
				action(value);
			};
		return {
			currentPath,
			dragging,
			expanded,
			onCreate,
			onDropBlocks: onDropBlocks ?? null,
			onDuplicate: done(onDuplicate),
			onMove: (pages, target, place) => {
				setSelection({ anchor: null, paths: NO_SELECTION });
				onMove(pages, target, place);
			},
			onMoveTo: (pages) => {
				setMoving(pages);
				setPicking(true);
			},
			onOpen,
			onRename,
			onToggle,
			onTrash: done(onTrash),
			over: over ? { path: over.node.path, place: over.place } : null,
			pick: (node, event) => {
				if (node.kind !== "page") {
					return false;
				}
				const open = ordered.find((entry) => entry.path === currentPath);
				const next = pickedSelection(
					node,
					event,
					{ anchor: selection.anchor, paths: selected },
					rows,
					open
				);
				setSelection(next ?? { anchor: node.path, paths: NO_SELECTION });
				return next !== null;
			},
			selected,
			setDragging,
			setOver: (next) =>
				setOverState((old) =>
					old?.node.path === next?.node.path && old?.place === next?.place
						? old
						: next
				),
			startDrag: (node) => {
				setKept(node.path);
				if (!selected.has(node.path)) {
					setSelection({ anchor: node.path, paths: NO_SELECTION });
				}
				return targets(node);
			},
			targets,
			touch,
			workspace,
		};
	}, [
		currentPath,
		dragging,
		expanded,
		onCreate,
		onDropBlocks,
		onDuplicate,
		onMove,
		onOpen,
		onRename,
		onToggle,
		onTrash,
		ordered,
		over,
		rows,
		selected,
		selection.anchor,
		touch,
		workspace,
	]);

	const focusRow = (path: string) => {
		// In a long list the row may be out of view, and not there to focus.
		flushSync(() => setKept(path));
		const row = rootRef.current?.querySelector<HTMLElement>(
			`[data-tree-path="${CSS.escape(path)}"] [data-row-main]`
		);
		row?.focus();
	};

	// Right opens a row or goes to its first child; Left closes it or goes
	// to its parent.
	const openOrClose = (key: string, row: Row, index: number) => {
		const { node } = row;
		const open = expanded.has(node.path);
		const branch =
			node.kind === "folder" || (!node.database && node.children.length > 0);
		if (key === "ArrowLeft") {
			if (open && branch) {
				onToggle(node.path);
			} else if (row.parent) {
				focusRow(row.parent);
			}
			return;
		}
		if (!branch) {
			return;
		}
		const child = rows[index + 1];
		if (!open) {
			onToggle(node.path);
		} else if (child?.parent === node.path) {
			focusRow(child.node.path);
		}
	};

	// What a key does to a row and the selection, or null for nothing.
	const keyAction = (
		event: KeyboardEvent<HTMLDivElement>,
		node: TreeNode
	): (() => void) | null => {
		const mod = event.metaKey || event.ctrlKey;
		const key = event.key.toLowerCase();
		if (mod && key === "a") {
			return () =>
				setSelection({
					anchor: node.path,
					paths: new Set(
						rows
							.filter((entry) => entry.node.kind === "page")
							.map((entry) => entry.node.path)
					),
				});
		}
		if (key === "escape") {
			return selected.size > 0 ? clear : null;
		}
		if (node.kind !== "page") {
			return null;
		}
		if (key === "f2") {
			return () => onRename(node);
		}
		if (mod && key === "d") {
			return () => context.onDuplicate(context.targets(node));
		}
		const erase = key === "delete" || key === "backspace";
		return erase && !event.altKey
			? () => context.onTrash(context.targets(node))
			: null;
	};

	// The rows' keys, as in a file list: arrows move, Shift arrows select,
	// right and left open and close, F2 renames, Delete trashes.
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const target = event.target as HTMLElement;
		// Keys in a row's menu reach here through React; the menu has them.
		if (!event.currentTarget.contains(target)) {
			return;
		}
		const path =
			target.closest<HTMLElement>("[data-tree-path]")?.dataset.treePath;
		const index = rows.findIndex((entry) => entry.node.path === path);
		const row = rows[index];
		if (!row) {
			return;
		}
		const step = STEPS[event.key];
		if (step) {
			event.preventDefault();
			const to = step(rows, index);
			if (to) {
				focusRow(to.node.path);
			}
			if (to && event.shiftKey) {
				const from = selection.anchor ?? row.node.path;
				setSelection({
					anchor: from,
					paths: new Set(rangeOf(rows, from, to.node.path)),
				});
			}
			return;
		}
		if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
			event.preventDefault();
			openOrClose(event.key, row, index);
			return;
		}
		const action = keyAction(event, row.node);
		if (action) {
			event.preventDefault();
			event.stopPropagation();
			action();
		}
	};

	// Files stay below the pages, so a drop there lands above them.
	const last = nodes.findLast((node) => node.kind !== "file");
	const endHold = longPress((x, y) => setEndMenu(pointAnchor(x, y)));

	return (
		<TreeContext.Provider value={context}>
			{/* biome-ignore lint/a11y: the rows' buttons take focus; this listens for their keys and for drags leaving the tree */}
			<div
				className="flex flex-1 flex-col"
				onDragLeave={(event) => {
					const next = event.relatedTarget as Node | null;
					if (!(next && event.currentTarget.contains(next))) {
						setOverState(null);
						setEndOver(false);
					}
				}}
				onFocus={(event) => {
					const row = event.target.closest<HTMLElement>("[data-tree-path]");
					if (row?.dataset.treePath) {
						setKept(row.dataset.treePath);
					}
				}}
				onKeyDown={onKeyDown}
				ref={rootRef}
			>
				{rows.length > LONG_LIST ? (
					<LongList kept={kept} rows={rows} />
				) : (
					<ul className="m-0 list-none p-0">
						{nodes.map((node) => (
							<TreeRow depth={0} key={node.path} node={node} />
						))}
					</ul>
				)}
				{/* biome-ignore lint/a11y: the space below the rows: a drop there goes last, a right-click offers a new page; "New page" above does the same by keyboard */}
				<div
					{...endHold}
					className="relative min-h-8 flex-1"
					onContextMenu={(event) => {
						event.preventDefault();
						setEndMenu(menuPoint(event));
					}}
					onDragOver={(event) => {
						const fits =
							dragging && last && canDropAll(dragging, last, "after");
						setOverState(null);
						setEndOver(Boolean(fits));
						if (fits) {
							event.preventDefault();
							event.stopPropagation();
							event.dataTransfer.dropEffect = "move";
						}
					}}
					onDrop={(event) => {
						if (!(dragging && last && endOver)) {
							return;
						}
						event.preventDefault();
						event.stopPropagation();
						setDragging(null);
						setEndOver(false);
						context.onMove(dragging, last, "after");
					}}
				>
					{endOver ? (
						<div className="pointer-events-none absolute top-0 right-1 left-8 h-0.5 rounded-full bg-drop-line" />
					) : null}
				</div>
				{endMenu ? (
					<PageMenu
						anchor={endMenu}
						onClose={() => setEndMenu(null)}
						onCreate={() => onCreate(null)}
						topLevel
					/>
				) : null}
				<MovePicker
					moving={moving}
					nodes={nodes}
					onMove={context.onMove}
					onOpenChange={setPicking}
					open={picking}
				/>
			</div>
		</TreeContext.Provider>
	);
}

const SCROLLS = /auto|scroll/;

const scrollerOf = (element: HTMLElement): HTMLElement => {
	let at = element.parentElement;
	while (at && !SCROLLS.test(getComputedStyle(at).overflowY)) {
		at = at.parentElement;
	}
	return at ?? document.documentElement;
};

/** The rows of a long list: flat, each at its place, and only those in view. */
function LongList({ kept, rows }: { kept: string | null; rows: Row[] }) {
	const { expanded } = useTree();
	const listRef = useRef<HTMLUListElement>(null);
	const [view, setView] = useState({ from: 0, height: 28, to: 60 });
	const lines = useMemo(() => linesOf(rows, expanded), [rows, expanded]);

	useLayoutEffect(() => {
		const list = listRef.current;
		if (!list) {
			return;
		}
		const scroller = scrollerOf(list);
		const look = () => {
			// All rows have one height; which one depends on the screen.
			const height = list.querySelector("li")?.offsetHeight || 28;
			const above =
				scroller.getBoundingClientRect().top - list.getBoundingClientRect().top;
			const from = Math.max(0, Math.floor(above / height) - ROWS_AROUND);
			const to =
				Math.ceil((above + scroller.clientHeight) / height) + ROWS_AROUND;
			setView((old) =>
				old.from === from && old.to === to && old.height === height
					? old
					: { from, height, to }
			);
		};
		look();
		scroller.addEventListener("scroll", look, { passive: true });
		const observer = new ResizeObserver(look);
		observer.observe(scroller);
		return () => {
			scroller.removeEventListener("scroll", look);
			observer.disconnect();
		};
	}, []);

	return (
		<ul
			className="relative m-0 shrink-0 list-none p-0"
			ref={listRef}
			style={{ height: lines.length * view.height }}
		>
			{lines.map((line, index) => {
				const { depth, empty, node } = line;
				if (!(index >= view.from && index < view.to) && node.path !== kept) {
					return null;
				}
				const top = index * view.height;
				return empty ? (
					<li
						className="absolute inset-x-0"
						key={`${node.path}:empty`}
						style={{ top }}
					>
						<NothingInside depth={depth} />
					</li>
				) : (
					<TreeRow depth={depth} key={node.path} node={node} top={top} />
				);
			})}
		</ul>
	);
}

/**
 * A page with nothing inside shows no chevron: on hover only with a pointer,
 * and not at all on touch, where it would open nothing. A database and a
 * file never show one.
 */
function chevronVisibility(node: TreeNode, shown: boolean, touch: boolean) {
	if (node.database || node.kind === "file") {
		return "invisible";
	}
	if (shown) {
		return null;
	}
	return touch
		? "invisible"
		: "opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:invisible";
}

/** The page's emoji or image; a database without one shows a table icon, a file its type. */
function RowIcon({ node }: { node: TreeNode }) {
	if (node.kind === "file") {
		return (
			<FileIcon
				className="size-3.5 text-muted-foreground/70"
				path={node.path}
			/>
		);
	}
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
 * Where pages dragged over `node`'s row land, or null where they cannot.
 * `shown` is the row's subpages when they are open: below an open row is
 * above its first subpage.
 */
const dropAt = (
	event: DragEvent<HTMLDivElement>,
	dragging: TreeNode[],
	node: TreeNode,
	shown: TreeNode[]
): { node: TreeNode; place: DropPlace } | null => {
	let target = node;
	let at = placeAtPointer(event, !node.database);
	if (at === "inside" && !canDropAll(dragging, node, "inside")) {
		at = placeAtPointer(event, false);
	}
	const [first] = shown;
	if (at === "after" && first) {
		target = first;
		at = "before";
	}
	return canDropAll(dragging, target, at) ? { node: target, place: at } : null;
};

const rowClass = (state: {
	current: boolean;
	dragged: boolean;
	inside: boolean;
	selected: boolean;
	touch: boolean;
}) =>
	cn(
		"group/row relative flex items-center gap-2 rounded-xl pr-1 text-sm hover:bg-sidebar-accent hover:text-foreground has-[:focus-visible]:bg-sidebar-accent has-[:focus-visible]:text-foreground",
		LONG_PRESS_CLASS,
		state.touch ? "h-9" : "h-7",
		"pointer-coarse:h-11",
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

function TreeRow({
	depth,
	node,
	top,
}: {
	depth: number;
	node: TreeNode;
	/** Its place in a long list, which draws what is inside as rows of its own. */
	top?: number;
}) {
	const tree = useTree();
	const { dragging, expanded, over, touch } = tree;
	const [menu, setMenu] = useState<{
		anchor: MenuAnchor;
		nodes: TreeNode[];
	} | null>(null);
	const open = expanded.has(node.path);
	const current = node.path === tree.currentPath;
	// A folder or a page with pages inside keeps its chevron in view, so the
	// tree reads without an icon on every row.
	// A database's rows show in its grid, not here.
	const children = node.database ? [] : node.children;
	const branch = node.kind === "folder" || children.length > 0;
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

	return (
		<li
			className={top === undefined ? undefined : "absolute inset-x-0"}
			data-tree-path={node.path}
			style={{ top }}
		>
			{/* biome-ignore lint/a11y: the row's buttons are the keyboard path; drag, right-click and a long press add to them */}
			<div
				{...hold}
				className={rowClass({
					current,
					dragged: dragging?.some((entry) => entry.path === node.path) ?? false,
					inside: place === "inside",
					selected: tree.selected.has(node.path),
					touch,
				})}
				draggable={page && !touch}
				onContextMenu={onContextMenu}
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
					onClick={(event) => {
						if (tree.pick(node, event)) {
							return;
						}
						if (page || file) {
							tree.onOpen(node);
						} else {
							tree.onToggle(node.path);
						}
					}}
					type="button"
				>
					<RowIcon node={node} />
					<span className="truncate">{node.title}</span>
				</button>
				<RowButtons
					actions={actions}
					menuOpen={menu !== null}
					node={node}
					onMenu={(anchor) => setMenu({ anchor, nodes: tree.targets(node) })}
				/>
				<DropLine depth={depth} place={place} />
			</div>
			{menu ? (
				<RowMenu
					anchor={menu.anchor}
					node={node}
					nodes={menu.nodes}
					onClose={() => setMenu(null)}
				/>
			) : null}
			{open && top === undefined ? (
				<RowChildren depth={depth} node={node} />
			) : null}
		</li>
	);
}

/** What the end of a row offers: its menu, and a new page inside. */
function RowButtons({
	actions,
	menuOpen,
	node,
	onMenu,
}: {
	actions: boolean;
	menuOpen: boolean;
	node: TreeNode;
	onMenu: (anchor: MenuAnchor) => void;
}) {
	const tree = useTree();
	const { touch } = tree;
	const moreRef = useRef<HTMLButtonElement | null>(null);
	return (
		<>
			{actions ? (
				<button
					aria-label={`More for ${node.title}`}
					className={cn(
						ROW_BUTTON,
						ACTION_TAP,
						!(touch || menuOpen) &&
							"opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100",
						menuOpen && "bg-foreground/10"
					)}
					onClick={() => onMenu(moreRef)}
					ref={moreRef}
					type="button"
				>
					<MoreHorizontalIcon className="size-3.5" />
				</button>
			) : null}
			{node.kind === "file" ? null : (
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
			)}
		</>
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
	if (node.database) {
		return null;
	}
	if (node.children.length === 0) {
		return <NothingInside depth={depth} />;
	}
	return (
		<ul className="m-0 list-none p-0">
			{node.children.map((child) => (
				<TreeRow depth={depth + 1} key={child.path} node={child} />
			))}
		</ul>
	);
}

function NothingInside({ depth }: { depth: number }) {
	const { touch } = useTree();
	return (
		<p
			className={cn(
				"m-0 flex pointer-coarse:h-11 items-center text-muted-foreground text-xs",
				touch ? "h-9" : "h-7"
			)}
			style={{ paddingLeft: 4 + (depth + 1) * 12 + 28 }}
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

/** The New item's label: at the top level, in a database or in a page. */
const newLabelFor = (topLevel: boolean, database: boolean): string => {
	if (topLevel) {
		return "New page";
	}
	return database ? "New row" : "New page inside";
};

/** A menu item's keys, when the menu shows them. */
function Shortcut({ keys: text }: { keys: string | undefined }) {
	return text ? <DropdownMenuShortcut>{text}</DropdownMenuShortcut> : null;
}

/**
 * The menu for a page, a folder or the space below the pages: a new page
 * inside, Rename, Duplicate, Move to and Move to trash, for one page or
 * `count`. Leave an action out to leave out its item.
 */
export function PageMenu({
	anchor,
	count = 1,
	database = false,
	onClose,
	onCreate,
	onDuplicate,
	onMoveTo,
	onRename,
	onTrash,
	shortcuts = false,
	topLevel = false,
}: {
	anchor: MenuAnchor;
	count?: number;
	/** A database page: "New row" rather than a page inside. */
	database?: boolean;
	onClose: () => void;
	onCreate?: () => void;
	onDuplicate?: () => void;
	onMoveTo?: () => void;
	onRename?: () => void;
	onTrash?: () => void;
	/** Show the sidebar's keys; they work while a sidebar row has the focus. */
	shortcuts?: boolean;
	/** The space below the pages: "New page" at the top level. */
	topLevel?: boolean;
}) {
	const run = (action: () => void) => () => {
		onClose();
		action();
	};
	// Move to opens a picker, which keeps the focus the menu would hand back.
	const toPicker = useRef(false);
	const key = shortcuts ? keys() : undefined;
	const several = count > 1;
	const first =
		onCreate && !several ? (
			<DropdownMenuItem onClick={run(onCreate)}>
				<PlusIcon />
				{newLabelFor(topLevel, database)}
			</DropdownMenuItem>
		) : null;
	const middle = [
		onRename && !several ? (
			<DropdownMenuItem key="rename" onClick={run(onRename)}>
				<PencilIcon />
				Rename
				<Shortcut keys={key?.rename} />
			</DropdownMenuItem>
		) : null,
		onDuplicate ? (
			<DropdownMenuItem key="duplicate" onClick={run(onDuplicate)}>
				<CopyIcon />
				{several ? `Duplicate ${count} pages` : "Duplicate"}
				<Shortcut keys={key?.duplicate} />
			</DropdownMenuItem>
		) : null,
		onMoveTo ? (
			<DropdownMenuItem
				key="move"
				onClick={() => {
					toPicker.current = true;
					run(onMoveTo)();
				}}
			>
				<FolderInputIcon />
				{several ? `Move ${count} pages to…` : "Move to…"}
			</DropdownMenuItem>
		) : null,
	].filter(Boolean);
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
			<DropdownMenuContent
				anchor={anchor}
				className="w-max min-w-56 max-w-[calc(100vw-24px)]"
				finalFocus={() => !toPicker.current}
			>
				{first}
				{first && middle.length > 0 ? <DropdownMenuSeparator /> : null}
				{middle}
				{onTrash ? (
					<>
						{first || middle.length > 0 ? <DropdownMenuSeparator /> : null}
						<DropdownMenuItem onClick={run(onTrash)} variant="destructive">
							<Trash2Icon />
							{several ? `Move ${count} pages to trash` : "Move to trash"}
							<Shortcut keys={key?.trash} />
						</DropdownMenuItem>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
