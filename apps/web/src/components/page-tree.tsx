"use client";

import type { DraggedBlocks } from "@ground/editor/lib/page-drag";
import { cn } from "@ground/ui/lib/utils";
import {
	type KeyboardEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { MovePicker } from "@/components/app-parts";
import { PageList, scrollerOf } from "@/components/page-list";
import {
	isMac,
	type MenuAnchor,
	menuPoint,
	PageMenu,
	pointAnchor,
} from "@/components/page-menu";
import {
	LevelRow,
	NothingInside,
	TreeContext,
	type TreeContextValue,
} from "@/components/page-row";
import { longPress } from "@/lib/long-press";
import { canDropAll, type DropPlace, outermost } from "@/lib/page-moves";
import {
	type Entered,
	findPath,
	isBranch,
	type Line,
	levelOf,
	linesOf,
} from "@/lib/page-rows";
import { usePagesView } from "@/lib/pages-view";
import type { TreeNode, Workspace } from "@/lib/workspace";

/** Every page, file and folder, in tree order, open or not. */
const allNodes = (nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] => {
	for (const node of nodes) {
		out.push(node);
		allNodes(node.children, out);
	}
	return out;
};

/** The pages from row `from` to row `to`, both included. */
const rangeOf = (rows: Line[], from: string, to: string): string[] => {
	const end = rows.findIndex((row) => row.node.path === to);
	const found = rows.findIndex((row) => row.node.path === from);
	const start = found === -1 ? end : found;
	return rows
		.slice(Math.min(start, end), Math.max(start, end) + 1)
		.filter((row) => row.node.kind === "page")
		.map((row) => row.node.path);
};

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
	rows: Line[],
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

/**
 * Where Up, Down, Home and End go from row `index`; in the grid, with
 * `columns` tiles side by side, Left and Right too.
 */
const stepTo = (
	key: string,
	rows: Line[],
	index: number,
	columns: number | null
): { to: Line | undefined } | null => {
	const down = columns ?? 1;
	switch (key) {
		case "ArrowDown":
			return { to: rows[index + down] };
		case "ArrowUp":
			return { to: rows[index - down] };
		case "ArrowLeft":
			return columns ? { to: rows[index - 1] } : null;
		case "ArrowRight":
			return columns ? { to: rows[index + 1] } : null;
		case "End":
			return { to: rows.at(-1) };
		case "Home":
			return { to: rows[0] };
		default:
			return null;
	}
};

/** A collapsed page opens after a dragged page rests on it this long (docs/design/app-ui.md). */
const EXPAND_DELAY = 600;

const NO_SELECTION: ReadonlySet<string> = new Set();
/** The list and the grid show one level, so nothing is open in them. */
const NONE_OPEN: ReadonlySet<string> = new Set();

/**
 * Pages, files and folders, as the sidebar lists them (docs/design/app-ui.md,
 * Sidebar): as a tree, or one level at a time as a list or a grid. As in the
 * editor: Ctrl or Cmd click and Shift click select several pages, the arrow
 * keys move between rows, and the selection drags, copies and goes to the
 * trash together.
 */
export function PageTree({
	currentPath,
	expanded: opened,
	nodes,
	onCreate,
	onDropBlocks,
	onDuplicate,
	onMove,
	onOpen,
	onRename,
	onToggle: onToggleOpen,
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

	const view = usePagesView();
	const flat = view !== "tree";
	const expanded = flat ? NONE_OPEN : opened;
	const [entered, setEntered] = useState<Entered | null>(null);
	/** Where the list and the grid are, from the top level down. */
	const levels = useMemo(
		() => (flat ? levelOf(nodes, currentPath, entered) : []),
		[flat, nodes, currentPath, entered]
	);
	const level = levels.at(-1) ?? null;
	const shown = level ? level.children : nodes;
	const lines = useMemo(() => linesOf(shown, expanded), [shown, expanded]);
	const rows = useMemo(() => lines.filter((line) => !line.empty), [lines]);
	const trail = useMemo(
		() =>
			currentPath
				? (findPath(nodes, currentPath) ?? []).map((node) => node.path)
				: [],
		[nodes, currentPath]
	);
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

	const focusRow = useCallback((path: string) => {
		// In a long list the row may be out of view, and not there to focus.
		flushSync(() => setKept(path));
		const row = rootRef.current?.querySelector<HTMLElement>(
			`[data-tree-path="${CSS.escape(path)}"] [data-row-main]`
		);
		row?.focus();
	}, []);

	// Goes inside `path`, to its first row; or up to it, to the row come from.
	const goTo = useCallback(
		(path: string | null, from?: string) => {
			flushSync(() => {
				setSelection({ anchor: null, paths: NO_SELECTION });
				setEntered({ page: currentPath, path });
			});
			if (from) {
				focusRow(from);
				return;
			}
			const root = rootRef.current;
			if (root) {
				scrollerOf(root).scrollTop = 0;
				// Its first row; an empty one has only the row back up.
				const first =
					root.querySelector<HTMLElement>("[data-row-main]") ??
					root.querySelector<HTMLElement>("[data-level-up]");
				first?.focus({ preventScroll: true });
			}
		},
		[currentPath, focusRow]
	);
	const onToggle = flat ? goTo : onToggleOpen;
	const goUp = () => {
		if (level) {
			goTo(levels.at(-2)?.path ?? null, level.path);
		}
	};

	// A collapsed row held under the drag opens, so the page can go deeper.
	// The list and the grid stay: going inside would take the dragged row away.
	useEffect(() => {
		const path =
			!flat && over?.place === "inside" && !expanded.has(over.node.path)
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
	}, [over, expanded, flat, onToggle]);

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
			view,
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
		view,
		workspace,
	]);

	// Right opens a row or goes to its first child; Left closes it or goes
	// to its parent. In the list Right goes inside and Left goes back up.
	const openOrClose = (key: string, row: Line, index: number) => {
		const { node } = row;
		const open = expanded.has(node.path);
		const branch = isBranch(node);
		if (key === "ArrowLeft" && flat) {
			goUp();
			return;
		}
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

	const moveTo = (path: string, current: string, select: boolean) => {
		focusRow(path);
		if (select) {
			const anchor = selection.anchor ?? current;
			setSelection({ anchor, paths: new Set(rangeOf(rows, anchor, path)) });
		}
	};

	const onStep = (
		event: KeyboardEvent<HTMLDivElement>,
		current: string,
		to: Line | undefined
	) => {
		event.preventDefault();
		if (to) {
			moveTo(to.node.path, current, event.shiftKey);
		} else if (event.key === "ArrowUp") {
			// Above the first row is the one that goes back up.
			rootRef.current?.querySelector<HTMLElement>("[data-level-up]")?.focus();
		}
	};

	// The row back up: Left goes up as from any row, Down to the first one.
	const onLevelKey = (
		event: KeyboardEvent<HTMLDivElement>,
		target: HTMLElement
	) => {
		if (!target.closest("[data-level-up]")) {
			return;
		}
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			goUp();
		} else if (event.key === "ArrowDown" && rows[0]) {
			event.preventDefault();
			focusRow(rows[0].node.path);
		}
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
			onLevelKey(event, target);
			return;
		}
		const list =
			event.currentTarget.querySelector<HTMLElement>("[data-columns]");
		const step = stepTo(
			event.key,
			rows,
			index,
			view === "grid" ? Number(list?.dataset.columns) : null
		);
		if (step) {
			onStep(event, row.node.path, step.to);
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
	const last = shown.findLast((node) => node.kind !== "file");
	const endHold = longPress((x, y) => setEndMenu(pointAnchor(x, y)));

	return (
		<TreeContext.Provider value={context}>
			{/* biome-ignore lint/a11y: the rows' buttons take focus; this listens for their keys and for drags leaving the tree */}
			<div
				className={cn("flex flex-1 flex-col", !touch && "bg-inherit")}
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
				{level ? (
					<LevelRow
						node={level}
						onUp={goUp}
						upTo={levels.at(-2)?.title ?? null}
					/>
				) : null}
				{level && rows.length === 0 ? (
					<NothingInside left={32} />
				) : (
					<PageList kept={kept} lines={lines} trail={trail} />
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
						<div
							className={cn(
								"pointer-events-none absolute top-0 right-1 h-0.5 rounded-full bg-drop-line",
								flat ? "left-2" : "left-8"
							)}
						/>
					) : null}
				</div>
				{endMenu ? (
					<PageMenu
						anchor={endMenu}
						onClose={() => setEndMenu(null)}
						onCreate={() => onCreate(level)}
						topLevel={!level}
					/>
				) : null}
				<MovePicker
					moving={moving}
					nodes={nodes}
					onMove={context.onMove}
					onOpenChange={setPicking}
					open={picking}
					workspace={workspace}
				/>
			</div>
		</TreeContext.Provider>
	);
}
