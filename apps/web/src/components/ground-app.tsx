"use client";

import { dirname, relativePath, resolvePath } from "@ground/core/files/paths";
import type { PageLink } from "@ground/editor/react/ground-editor";
import type { DraggedBlocks } from "@ground/editor/react/page-drag";
import {
	decodeLocalPath,
	encodeLocalPath,
	isNoteLink,
} from "@ground/markdown/urls";
import { Dialog } from "@ground/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { usePhone } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import {
	BookOpenIcon,
	ChevronDownIcon,
	DownloadIcon,
	FileArchiveIcon,
	FolderOpenIcon,
	MenuIcon,
	MoreHorizontalIcon,
	PanelLeftCloseIcon,
	PanelLeftOpenIcon,
	PlusIcon,
	SearchIcon,
	SettingsIcon,
	SignpostIcon,
	Trash2Icon,
	UploadIcon,
} from "lucide-react";
import {
	type CSSProperties,
	type MouseEvent,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { AskButton, AskPanel } from "@/components/ask-panel";
import { CommandPalette, paletteShortcut } from "@/components/command-palette";
import {
	DictateButton,
	DictationBar,
	useCanDictate,
} from "@/components/dictation";
import { ExportDialog } from "@/components/export-dialog";
import { GithubMark } from "@/components/github-mark";
import { GroundMark } from "@/components/ground-mark";
import { ImportDialog } from "@/components/import-dialog";
import { NotionImportDialog } from "@/components/notion-import-dialog";
import { PageIconGlyph, PageIconProvider } from "@/components/page-icon";
import {
	type MenuAnchor,
	PageMenu,
	PageTree,
	pointAnchor,
} from "@/components/page-tree";
import { PageView, type SaveState } from "@/components/page-view";
import { SettingsDialog, settingsShortcut } from "@/components/settings-dialog";
import { TrashDialog } from "@/components/trash-dialog";
import { useUpdateWatch } from "@/lib/app-update";
import { appendBlocks } from "@/lib/block-moves";
import { GUIDE_PATH, writeGuide } from "@/lib/guide";
import { openDocs, openSource } from "@/lib/help";
import { LONG_PRESS_CLASS, longPress } from "@/lib/long-press";
import { canDrop, type DropPlace, dropPage } from "@/lib/page-moves";
import {
	autoStartModel,
	indexPage,
	startSearchModel,
	syncIndex,
} from "@/lib/semantic";
import { type SidebarStyle, useSidebarStyle } from "@/lib/sidebar-style";
import {
	canOpenFolder,
	createPage,
	deleteForever,
	duplicatePage,
	openFolder,
	reopenFolder,
	restorePage,
	scanTrash,
	scanWorkspace,
	startWorkspace,
	type TreeNode,
	trashedPages,
	trashPage,
	type Workspace,
} from "@/lib/workspace";

const LAST_PAGE_KEY = "ground:last-page";
const EXPANDED_KEY = "ground:expanded";
/** Bumped when people who already had pages should get the guide too. */
const GUIDE_KEY = "ground:guide-2";
const SIDEBAR_WIDTH_KEY = "ground:sidebar-width";
const SIDEBAR_HIDDEN_KEY = "ground:sidebar-hidden";
const SIDEBAR_WIDTH = 248;
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 400;

/** Where `path` is after the page at `from` moved to `to`, with its subpages. */
const movedPath = (path: string, from: string, to: string): string => {
	if (path === from) {
		return to;
	}
	const fromDir = `${from.slice(0, -".md".length)}/`;
	return path.startsWith(fromDir)
		? `${to.slice(0, -".md".length)}/${path.slice(fromDir.length)}`
		: path;
};

/** The page in the address, `?page=`, so Back, Forward and reload find it. */
const PAGE_PARAM = "page";

const pageInUrl = (): string | null =>
	typeof window === "undefined"
		? null
		: new URLSearchParams(window.location.search).get(PAGE_PARAM);

const urlForPage = (path: string): string => {
	const url = new URL(window.location.href);
	if (url.searchParams.get(PAGE_PARAM) !== path) {
		// A database's open view belongs to that page only.
		url.searchParams.delete("view");
	}
	url.searchParams.set(PAGE_PARAM, path);
	return url.toString();
};

const clampSidebar = (width: number): number =>
	Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width)));

/** `Ctrl \`, or `⌘\` on a Mac. */
const sidebarShortcut = (): string =>
	typeof navigator !== "undefined" && navigator.userAgent.includes("Mac")
		? "⌘\\"
		: "Ctrl \\";

const findPath = (nodes: TreeNode[], path: string): TreeNode[] | null => {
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

const findTitle = (nodes: TreeNode[], title: string): TreeNode | null => {
	const key = title.toLowerCase();
	for (const node of nodes) {
		if (node.kind === "page" && node.title.toLowerCase() === key) {
			return node;
		}
		const inner = findTitle(node.children, title);
		if (inner) {
			return inner;
		}
	}
	return null;
};

/** The workspace path a page link points to, read from the page that holds it. */
const linkedPath = (from: string, url: string): string | null => {
	if (!isNoteLink(url)) {
		return null;
	}
	return resolvePath(dirname(from), decodeLocalPath(url.split("#")[0] ?? ""));
};

/** How many pages have `title`, open or not. */
const countTitle = (nodes: TreeNode[], title: string): number =>
	nodes.reduce(
		(sum, node) =>
			sum +
			(node.kind === "page" && node.title === title ? 1 : 0) +
			countTitle(node.children, title),
		0
	);

/** The message for one thing, or for several. */
const forCount = (count: number, one: string, several: string): string =>
	count > 1 ? several : one;

/**
 * The page trashing `targets` takes the open page from (one of them, or one
 * holding it), and the page above it to open instead ("" for none).
 */
const leavingPage = (
	nodes: TreeNode[],
	targets: string[],
	opened: string
): { above: string; holding: string | undefined } => {
	const holding = targets.find(
		(target) =>
			opened === target ||
			opened.startsWith(`${target.slice(0, -".md".length)}/`)
	);
	const parent = holding ? findPath(nodes, holding)?.at(-2) : undefined;
	return { above: parent?.kind === "page" ? parent.path : "", holding };
};

/**
 * Moves pages one at a time: all inside `target`, or each below the one
 * moved before it. Says whether any moved; `onMove` hears each move.
 */
const dropAll = async (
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

/**
 * The link a page dropped into the open page becomes: by title, with its
 * path when another page has the same title. Null for a folder.
 */
const pageLink = (
	nodes: TreeNode[] | null,
	from: string | null,
	path: string
): PageLink | null => {
	const node = nodes ? findPath(nodes, path)?.at(-1) : undefined;
	if (!(nodes && from && node?.kind === "page")) {
		return null;
	}
	return countTitle(nodes, node.title) > 1
		? {
				title: node.title,
				url: encodeLocalPath(relativePath(dirname(from), path)),
			}
		: { title: node.title };
};

/** Puts trashed pages back, one at a time, and gives where the first went. */
const restoreAll = async (
	workspace: Workspace,
	trashed: string[]
): Promise<string> => {
	const restored: string[] = [];
	for (const path of trashed) {
		// biome-ignore lint/performance/noAwaitInLoops: one at a time, so two pages never take the same name
		restored.push(await restorePage(workspace, path));
	}
	return restored[0] ?? "";
};

const storageKey = (base: string, workspace: Workspace) =>
	`${base}:${workspace.local ? workspace.label : ""}`;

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

/**
 * Sidebar width and hidden state, remembered on this device. Dragging the edge
 * moves a CSS variable while the pointer is down, so the editor does not render
 * on every pixel; the width is saved on release.
 */
function useSidebarLayout() {
	const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_WIDTH);
	const [sidebarHidden, setSidebarHidden] = useState(false);
	const [peek, setPeek] = useState(false);
	const [resizing, setResizing] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
		if (saved > 0) {
			setSidebarWidth(clampSidebar(saved));
		}
		setSidebarHidden(localStorage.getItem(SIDEBAR_HIDDEN_KEY) === "1");
	}, []);

	const toggleSidebar = useCallback(() => {
		const hidden = localStorage.getItem(SIDEBAR_HIDDEN_KEY) !== "1";
		localStorage.setItem(SIDEBAR_HIDDEN_KEY, hidden ? "1" : "0");
		setSidebarHidden(hidden);
		setPeek(false);
	}, []);

	const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) {
			return;
		}
		event.preventDefault();
		const handle = event.currentTarget;
		const startX = event.clientX;
		let width = sidebarWidth;
		handle.setPointerCapture(event.pointerId);
		setResizing(true);
		const onMove = (move: PointerEvent) => {
			width = clampSidebar(sidebarWidth + move.clientX - startX);
			rootRef.current?.style.setProperty("--sidebar-width", `${width}px`);
		};
		const onUp = () => {
			handle.removeEventListener("pointermove", onMove);
			handle.removeEventListener("pointerup", onUp);
			handle.removeEventListener("pointercancel", onUp);
			setResizing(false);
			setSidebarWidth(width);
			localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));
		};
		handle.addEventListener("pointermove", onMove);
		handle.addEventListener("pointerup", onUp);
		handle.addEventListener("pointercancel", onUp);
	};

	// Ctrl \ (Cmd \ on a Mac) hides or shows the sidebar.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				(event.metaKey || event.ctrlKey) &&
				(event.key === "\\" || event.code === "Backslash")
			) {
				event.preventDefault();
				event.stopPropagation();
				toggleSidebar();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [toggleSidebar]);

	// The peek card closes when the pointer leaves it. A pointer that touched the
	// window edge and left without crossing the card closes it here.
	useEffect(() => {
		if (!peek || resizing) {
			return;
		}
		const close = () => setPeek(false);
		const onMove = (event: PointerEvent) => {
			if (event.clientX > sidebarWidth + 24) {
				close();
			}
		};
		const root = document.documentElement;
		root.addEventListener("pointerleave", close);
		window.addEventListener("pointermove", onMove);
		return () => {
			root.removeEventListener("pointerleave", close);
			window.removeEventListener("pointermove", onMove);
		};
	}, [peek, resizing, sidebarWidth]);

	return {
		peek,
		resizing,
		rootRef,
		setPeek,
		sidebarHidden,
		sidebarWidth,
		startResize,
		toggleSidebar,
	};
}

/** Classes of the desktop sidebar for its style, and whether it is hidden or peeking. */
const asideClass = (
	style: SidebarStyle,
	hidden: boolean,
	peek: boolean
): string =>
	cn(
		"relative hidden w-[var(--sidebar-width)] shrink-0 flex-col text-sidebar-foreground md:flex",
		// Standard shares the page's surface; a card (Floating, peek) and the
		// Inset window take the sidebar fill.
		style === "standard" && !hidden ? "bg-background" : "bg-sidebar",
		(style === "floating" || hidden) &&
			"md:overflow-hidden md:rounded-2xl md:shadow-float",
		style === "floating" && !hidden && "md:my-2 md:ml-2",
		// Hidden: the sidebar leaves the layout and slides in over the page
		// while the pointer is at the left edge.
		hidden &&
			"md:fixed md:inset-y-2 md:left-2 md:z-40 md:transition-[translate,visibility] md:duration-150 md:ease-out",
		hidden && !peek && "md:invisible md:-translate-x-[calc(100%+1rem)]"
	);

/** Classes of the page column; Inset makes it a card. */
const pageColumnClass = (style: SidebarStyle, hidden: boolean): string =>
	cn(
		"flex min-w-0 flex-1 flex-col bg-background",
		style === "inset" &&
			"md:my-2 md:mr-2 md:overflow-hidden md:rounded-2xl md:shadow-sm",
		style === "inset" && hidden && "md:ml-2"
	);

/**
 * Desktop window only (index.css): the page blurs under the top bar, strongest
 * at the top edge. Each layer is one blur strength masked to its own band.
 */
function BarBlur() {
	return (
		<div aria-hidden="true" data-slot="bar-blur">
			<span />
			<span />
			<span />
			<span />
			<span />
		</div>
	);
}

/** A right-click or a long press on a page in the breadcrumb opens its menu. */
const crumbMenuHandlers = (
	node: TreeNode,
	openMenu: (menu: { anchor: MenuAnchor; node: TreeNode }) => void
) => {
	if (node.kind !== "page") {
		return {};
	}
	return {
		...longPress((x, y) => openMenu({ anchor: pointAnchor(x, y), node })),
		onContextMenu: (event: MouseEvent) => {
			event.preventDefault();
			openMenu({ anchor: pointAnchor(event.clientX, event.clientY), node });
		},
	};
};

/** The menu a right-click on a page in the breadcrumb opens, while open. */
function CrumbMenu({
	menu,
	onClose,
	onCreate,
	onDuplicate,
	onRename,
	onTrash,
}: {
	menu: { anchor: MenuAnchor; node: TreeNode } | null;
	onClose: () => void;
	onCreate: (node: TreeNode) => void;
	onDuplicate: (node: TreeNode) => void;
	onRename: (node: TreeNode) => void;
	onTrash: (node: TreeNode) => void;
}) {
	if (!menu) {
		return null;
	}
	const { node } = menu;
	return (
		<PageMenu
			anchor={menu.anchor}
			database={Boolean(node.database)}
			onClose={onClose}
			onCreate={() => onCreate(node)}
			onDuplicate={() => onDuplicate(node)}
			onRename={() => onRename(node)}
			onTrash={() => onTrash(node)}
		/>
	);
}

/** The app: a folder of Markdown pages, the page tree and the editor. */
export function GroundApp() {
	const [workspace, setWorkspace] = useState<Workspace | null>(null);
	const [reopenName, setReopenName] = useState<string | null>(null);
	const [tree, setTree] = useState<TreeNode[] | null>(null);
	const [currentPath, setCurrentPath] = useState<string | null>(null);
	const [expanded, setExpanded] = useState<Set<string>>(new Set());
	const [drawer, setDrawer] = useState(false);
	const [palette, setPalette] = useState(false);
	const [settings, setSettings] = useState(false);
	const [exporting, setExporting] = useState<"page" | "workspace" | null>(null);
	const [importing, setImporting] = useState(false);
	const [importingNotion, setImportingNotion] = useState(false);
	const [asking, setAsking] = useState(false);
	const sidebarStyle = useSidebarStyle();
	const [saveState, setSaveState] = useState<SaveState>("saved");
	const [savedAt, setSavedAt] = useState<Date | null>(null);
	const [newPath, setNewPath] = useState<string | null>(null);
	const [folderSupport, setFolderSupport] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const [trash, setTrash] = useState<TreeNode[]>([]);
	const [trashOpen, setTrashOpen] = useState(false);
	/** The menu a right-click on a page in the breadcrumb opens. */
	const [crumbMenu, setCrumbMenu] = useState<{
		anchor: MenuAnchor;
		node: TreeNode;
	} | null>(null);
	// A "Moved to trash" message would sit on top of the Trash sheet on a phone.
	useEffect(() => {
		if (trashOpen) {
			toast.dismiss();
		}
	}, [trashOpen]);
	const flushPage = useRef<(() => Promise<void>) | null>(null);
	useUpdateWatch(flushPage);
	/** Bumped when the sidebar changed the open page's file, so it reads it again. */
	const [pageEpoch, setPageEpoch] = useState(0);
	const dictation = useCanDictate();
	const {
		peek,
		resizing,
		rootRef,
		setPeek,
		sidebarHidden,
		sidebarWidth,
		startResize,
		toggleSidebar,
	} = useSidebarLayout();

	const load = useCallback(
		async (
			next: Workspace,
			openPath?: string,
			reread = false,
			urlPage?: string | null
		) => {
			const [scanned, trashed] = await Promise.all([
				scanWorkspace(next),
				scanTrash(next).then(trashedPages, () => []),
			]);
			const { guide, nodes } = await withGuide(next, scanned);
			// The page asked for, the guide the first time, the page in the address
			// after a reload, then the page open last time.
			const wanted = [
				openPath,
				guide ? GUIDE_PATH : null,
				urlPage,
				localStorage.getItem(storageKey(LAST_PAGE_KEY, next)),
			];
			const start =
				wanted
					.map((path) => (path ? findPath(nodes, path)?.at(-1) : undefined))
					.find(Boolean) || firstPage(nodes);
			const opened: string[] = JSON.parse(
				localStorage.getItem(storageKey(EXPANDED_KEY, next)) ?? "[]"
			);
			setWorkspace(next);
			setTree(nodes);
			setTrash(trashed);
			setExpanded(new Set(opened));
			setCurrentPath(start?.kind === "page" ? start.path : null);
			if (reread) {
				setPageEpoch((count) => count + 1);
			}
		},
		[]
	);

	useEffect(() => {
		setFolderSupport(canOpenFolder());
		startSearchModel().catch(() => undefined);
		startWorkspace().then(
			(startup) => {
				if (startup.kind === "reopen") {
					setReopenName(startup.name);
					return load(startup.fallback, undefined, false, pageInUrl());
				}
				return load(startup.workspace, undefined, false, pageInUrl());
			},
			() => setProblem("This browser does not let Ground keep files.")
		);
	}, [load]);

	// Pick up pages added, renamed or removed in another app.
	useEffect(() => {
		if (!workspace) {
			return;
		}
		const rescan = () => {
			if (document.visibilityState === "visible") {
				scanWorkspace(workspace).then(setTree, () => undefined);
			}
		};
		window.addEventListener("focus", rescan);
		document.addEventListener("visibilitychange", rescan);
		return () => {
			window.removeEventListener("focus", rescan);
			document.removeEventListener("visibilitychange", rescan);
		};
	}, [workspace]);

	// Ctrl , (Cmd , on a Mac) opens Settings.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "," && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				event.stopPropagation();
				setPalette(false);
				setSettings(true);
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, []);

	// Keep search by meaning in step with pages added, renamed or removed.
	useEffect(() => {
		if (workspace && tree) {
			syncIndex(workspace);
		}
	}, [workspace, tree]);

	// First start: the Default search model downloads and indexes by itself.
	useEffect(() => {
		if (workspace) {
			autoStartModel(workspace).catch(() => undefined);
		}
	}, [workspace]);

	const onSaved = useCallback(
		(path: string, text: string) => {
			if (workspace) {
				indexPage(workspace, path, text);
			}
		},
		[workspace]
	);

	useEffect(() => {
		if (workspace && currentPath) {
			localStorage.setItem(storageKey(LAST_PAGE_KEY, workspace), currentPath);
		}
	}, [workspace, currentPath]);

	useEffect(() => {
		if (workspace) {
			localStorage.setItem(
				storageKey(EXPANDED_KEY, workspace),
				JSON.stringify([...expanded])
			);
		}
	}, [workspace, expanded]);

	const trail = useMemo(
		() => (tree && currentPath ? (findPath(tree, currentPath) ?? []) : []),
		[tree, currentPath]
	);
	const current = trail.at(-1) ?? null;
	const childTitles = useMemo(
		() => current?.children.map((child) => child.title) ?? [],
		[current]
	);

	// Keep the open page visible in the tree.
	useEffect(() => {
		const parents = trail.slice(0, -1).map((node) => node.path);
		if (parents.some((path) => !expanded.has(path))) {
			setExpanded((old) => new Set([...old, ...parents]));
		}
	}, [trail, expanded]);

	// The page being left finishes saving first, a title change included, so
	// the next page reads what it wrote; a path the rename moved follows it.
	const lastMove = useRef<{ from: string; to: string } | null>(null);
	const open = useCallback(async (path: string) => {
		lastMove.current = null;
		await flushPage.current?.();
		const move = lastMove.current as { from: string; to: string } | null;
		setCurrentPath(move ? movedPath(path, move.from, move.to) : path);
		setDrawer(false);
	}, []);

	// Each page opened is a step in the browser's history: Back and Forward go
	// between pages, and the address keeps the page for a reload. A page that
	// only moved, by a rename, takes the place of its old address.
	/** Set by Back and Forward: the page they open is already in the address. */
	const historyMode = useRef<"push" | "replace">("replace");
	const shown = useRef<{ path: string; workspace: string } | null>(null);
	/** Renames so far, so an older address still finds its page. */
	const moves = useRef<{ from: string; to: string }[]>([]);
	useEffect(() => {
		if (!(workspace && currentPath)) {
			return;
		}
		const id = storageKey("", workspace);
		const before = shown.current;
		const rename = moves.current.at(-1);
		const renamed =
			before !== null &&
			rename !== undefined &&
			before.path !== currentPath &&
			movedPath(before.path, rename.from, rename.to) === currentPath;
		const mode =
			before?.workspace === id && !renamed ? historyMode.current : "replace";
		shown.current = { path: currentPath, workspace: id };
		historyMode.current = "push";
		if (pageInUrl() === currentPath) {
			return;
		}
		const state = { groundPage: currentPath };
		if (mode === "push") {
			window.history.pushState(state, "", urlForPage(currentPath));
		} else {
			window.history.replaceState(state, "", urlForPage(currentPath));
		}
	}, [workspace, currentPath]);

	useEffect(() => {
		const onPopState = () => {
			const asked = pageInUrl();
			if (!(tree && asked)) {
				return;
			}
			const path = moves.current.reduce(
				(at, move) => movedPath(at, move.from, move.to),
				asked
			);
			const node = findPath(tree, path)?.at(-1);
			if (node?.kind !== "page") {
				// The page is gone: the address shows the open page again.
				if (currentPath) {
					window.history.replaceState(
						{ groundPage: currentPath },
						"",
						urlForPage(currentPath)
					);
				}
				return;
			}
			if (path !== asked) {
				window.history.replaceState({ groundPage: path }, "", urlForPage(path));
			}
			if (path !== currentPath) {
				historyMode.current = "replace";
				open(path);
			}
		};
		window.addEventListener("popstate", onPopState);
		return () => window.removeEventListener("popstate", onPopState);
	}, [tree, currentPath, open]);

	const onSaveState = useCallback((state: SaveState) => {
		setSaveState(state);
		if (state === "saved") {
			setSavedAt(new Date());
		}
	}, []);

	const newPage = async (parent: TreeNode | null, title?: string) => {
		if (!workspace) {
			return;
		}
		// Saves the open page first: a subpage is added to its parent's body.
		await flushPage.current?.();
		const { path } = await createPage(workspace, parent, title);
		if (parent) {
			setExpanded((old) => new Set([...old, parent.path]));
		}
		setNewPath(path);
		await load(workspace, path);
		setDrawer(false);
	};

	// A subpage made from the editor's slash menu: the tree shows it and it opens.
	const openNew = async (path: string) => {
		if (!workspace) {
			return;
		}
		if (currentPath) {
			setExpanded((old) => new Set([...old, currentPath]));
		}
		setNewPath(path);
		await load(workspace, path);
	};

	/**
	 * Saves the open page, a pending rename included, and returns the tree as
	 * the files are now, with `at` giving a path's place after that rename.
	 */
	const settle = async (): Promise<{
		at: (path: string) => string;
		nodes: TreeNode[];
	} | null> => {
		if (!workspace) {
			return null;
		}
		lastMove.current = null;
		await flushPage.current?.();
		const move = lastMove.current as { from: string; to: string } | null;
		return {
			at: (path) => (move ? movedPath(path, move.from, move.to) : path),
			nodes: await scanWorkspace(workspace),
		};
	};

	/** Open rows follow a page that moved from `from` to `to`; `expand` opens too. */
	const followMove = (
		next: Workspace,
		from: string,
		to: string,
		expand?: string
	) => {
		const key = storageKey(EXPANDED_KEY, next);
		const opened: string[] = JSON.parse(localStorage.getItem(key) ?? "[]");
		const paths = opened.map((path) => movedPath(path, from, to));
		localStorage.setItem(
			key,
			JSON.stringify(
				expand && !paths.includes(expand) ? [...paths, expand] : paths
			)
		);
	};

	// The pages go to `.trash/` with their subpages. When the open page was
	// one of them or inside one, its parent opens, or the first page when it
	// was at the top; another open page stays open.
	// A message says so and offers Undo.
	const moveToTrash = async (paths: string[]) => {
		const settled = await settle();
		if (!(workspace && settled) || paths.length === 0) {
			return;
		}
		const targets = paths.map(settled.at);
		const opened = currentPath ? settled.at(currentPath) : "";
		const { above, holding } = leavingPage(settled.nodes, targets, opened);
		const trashed: string[] = [];
		for (const target of targets) {
			// biome-ignore lint/performance/noAwaitInLoops: one at a time, so two pages never take the same name in the trash
			trashed.push(await trashPage(workspace, target));
		}
		setNewPath(null);
		await load(workspace, holding ? above : opened, true);
		toast(
			forCount(
				trashed.length,
				"Moved to trash",
				`Moved ${trashed.length} pages to trash`
			),
			{
				action: {
					label: "Undo",
					onClick: () => {
						restoreAll(workspace, trashed)
							.then((restored) => load(workspace, restored, true))
							.catch(() =>
								toast.error(
									forCount(
										trashed.length,
										"The page could not be put back.",
										"The pages could not be put back."
									)
								)
							);
					},
				},
			}
		);
	};

	// Rename from the sidebar: the page opens with its title selected.
	const renameFromTree = async (node: TreeNode) => {
		const settled = await settle();
		if (!settled) {
			return;
		}
		const path = settled.at(node.path);
		setNewPath(path);
		setCurrentPath(path);
		setPageEpoch((count) => count + 1);
		setDrawer(false);
	};

	// Opens the guide, writing it first when it is not in the workspace.
	const openGuide = async () => {
		const settled = await settle();
		if (!(workspace && settled)) {
			return;
		}
		try {
			if (!findPath(settled.nodes, GUIDE_PATH)) {
				await writeGuide(workspace);
			}
			setNewPath(null);
			await load(workspace, GUIDE_PATH, true);
			setDrawer(false);
		} catch {
			toast.error("The guide could not be added.");
		}
	};

	// Each copy, with its subpages, goes beside its page. One copy opens;
	// after copying several, the open page stays open.
	const duplicateFromTree = async (nodes: TreeNode[]) => {
		const settled = await settle();
		if (!(workspace && settled) || nodes.length === 0) {
			return;
		}
		try {
			const copies: string[] = [];
			for (const node of nodes) {
				// biome-ignore lint/performance/noAwaitInLoops: one at a time, so two copies never take the same name
				copies.push(await duplicatePage(workspace, settled.at(node.path)));
			}
			const opened = currentPath ? settled.at(currentPath) : undefined;
			setNewPath(null);
			await load(workspace, copies.length === 1 ? copies[0] : opened, true);
			setDrawer(false);
		} catch {
			toast.error(
				forCount(
					nodes.length,
					"The page could not be copied.",
					"The pages could not be copied."
				)
			);
		}
	};

	// Pages dragged in the sidebar move there with their subpages, in the
	// order they show, each below the one before; the open page stays open,
	// at its new path if it was one that moved.
	const moveFromTree = async (
		nodes: TreeNode[],
		target: TreeNode,
		place: DropPlace
	) => {
		const settled = await settle();
		if (!(workspace && settled)) {
			return;
		}
		let opened = currentPath ? settled.at(currentPath) : undefined;
		try {
			const moved = await dropAll(
				workspace,
				settled.nodes,
				nodes.map((node) => settled.at(node.path)),
				settled.at(target.path),
				place,
				(from, to, into) => {
					followMove(workspace, from, to, into);
					opened = opened && movedPath(opened, from, to);
				}
			);
			if (moved) {
				setNewPath(null);
				await load(workspace, opened, true);
			}
		} catch {
			toast.error(
				forCount(
					nodes.length,
					"The page could not be moved.",
					"The pages could not be moved."
				)
			);
			await load(workspace, opened, true);
		}
	};

	// Blocks dragged from the open page onto another page's row go to the
	// end of that page.
	const moveBlocks = async (target: TreeNode, blocks: DraggedBlocks) => {
		if (!(workspace && currentPath && tree)) {
			return;
		}
		const to = findPath(tree, target.path)?.at(-1) ?? target;
		try {
			const text = await appendBlocks(workspace, currentPath, to, blocks.nodes);
			blocks.remove();
			indexPage(workspace, to.path, text);
			const count = blocks.nodes.length;
			toast(
				`Moved ${forCount(count, "a block", `${count} blocks`)} to ${to.title}`,
				{ action: { label: "Open", onClick: () => open(to.path) } }
			);
		} catch {
			toast.error(
				forCount(
					blocks.nodes.length,
					"The block could not be moved.",
					"The blocks could not be moved."
				)
			);
		}
	};

	// A page dragged from the sidebar into the open page becomes a link: by
	// title, with its path when another page has the same title.
	const linkPage = useCallback(
		(path: string) => pageLink(tree, currentPath, path),
		[tree, currentPath]
	);

	const restoreFromTrash = async (page: TreeNode) => {
		if (!workspace) {
			return;
		}
		const path = await restorePage(workspace, page.path);
		await load(workspace, path);
		setTrashOpen(false);
	};

	const deleteFromTrash = async (page: TreeNode) => {
		if (!workspace) {
			return;
		}
		await deleteForever(workspace, page.path);
		const left = await scanTrash(workspace).then(trashedPages);
		setTrash(left);
		if (left.length === 0) {
			setTrashOpen(false);
		}
	};

	const pickFolder = async () => {
		const next = await openFolder().catch(() => null);
		if (next) {
			setReopenName(null);
			await load(next);
			setDrawer(false);
		}
	};

	const reopen = async () => {
		const next = await reopenFolder().catch(() => null);
		if (next) {
			setReopenName(null);
			await load(next);
		}
	};

	const onTreeChange = useCallback(() => {
		if (workspace) {
			load(workspace, currentPath ?? undefined);
		}
	}, [workspace, load, currentPath]);

	// The tree picks up the new name; the open page stays open, at its new path
	// if the rename moved it.
	const onRenamed = useCallback(
		async (from: string, to: string) => {
			if (!workspace) {
				return;
			}
			lastMove.current = { from, to };
			moves.current.push({ from, to });
			setTree(await scanWorkspace(workspace));
			setExpanded(
				(old) => new Set([...old].map((path) => movedPath(path, from, to)))
			);
			setCurrentPath((old) => old && movedPath(old, from, to));
		},
		[workspace]
	);

	const openTitle = useCallback(
		(title: string, url?: string) => {
			if (!tree) {
				return;
			}
			// A link with a path opens that page; two pages can share a title.
			const path = url && currentPath ? linkedPath(currentPath, url) : null;
			const linked = path ? findPath(tree, path)?.at(-1) : undefined;
			// A subpage of the open page wins over another page with its title.
			const node =
				linked ??
				current?.children.find((child) => child.title === title) ??
				findTitle(tree, title);
			if (node) {
				open(node.path);
			}
		},
		[tree, currentPath, current, open]
	);

	const toggle = (path: string) =>
		setExpanded((old) => {
			const next = new Set(old);
			if (next.has(path)) {
				next.delete(path);
			} else {
				next.add(path);
			}
			return next;
		});

	if (problem) {
		return (
			<main
				className="flex h-svh items-center justify-center px-5 text-muted-foreground"
				data-tauri-drag-region
			>
				{problem}
			</main>
		);
	}
	if (!(workspace && tree)) {
		return <main className="h-svh" data-tauri-drag-region />;
	}

	const sidebarTop = (touch: boolean) => (
		<SidebarHeader
			hidden={sidebarHidden}
			name={workspace.local ? workspace.label : "Ground"}
			onExport={() => {
				setDrawer(false);
				setExporting("workspace");
			}}
			onGuide={openGuide}
			onImport={() => {
				setDrawer(false);
				setImporting(true);
			}}
			onImportNotion={() => {
				setDrawer(false);
				setImportingNotion(true);
			}}
			onNewPage={() => newPage(null)}
			onOpenFolder={folderSupport ? pickFolder : null}
			onSearch={() => {
				setDrawer(false);
				setPalette(true);
			}}
			onSettings={() => {
				setDrawer(false);
				setSettings(true);
			}}
			onToggle={toggleSidebar}
			onTrash={
				trash.length > 0
					? () => {
							setDrawer(false);
							setTrashOpen(true);
						}
					: null
			}
			otherFolder={workspace.local}
			touch={touch}
		/>
	);

	const trashFromTree = (nodes: TreeNode[]) => {
		moveToTrash(nodes.map((node) => node.path)).catch(() =>
			toast.error(
				forCount(
					nodes.length,
					"The page could not be moved to the trash.",
					"The pages could not be moved to the trash."
				)
			)
		);
	};

	const sidebarTree = (touch: boolean) => (
		<div className="flex min-h-full flex-col px-2 pb-2">
			{tree.length > 0 ? null : (
				<p
					className={cn(
						"m-0 flex items-center pl-8 text-[13px] text-muted-foreground/70",
						touch ? "h-9" : "h-7"
					)}
				>
					No pages yet
				</p>
			)}
			<PageTree
				currentPath={currentPath}
				expanded={expanded}
				nodes={tree}
				onCreate={(parent) => {
					newPage(parent).catch(() => undefined);
				}}
				onDropBlocks={(target, blocks) => {
					moveBlocks(target, blocks).catch(() => undefined);
				}}
				onDuplicate={(nodes) => {
					duplicateFromTree(nodes).catch(() => undefined);
				}}
				onMove={(nodes, target, place) => {
					moveFromTree(nodes, target, place).catch(() => undefined);
				}}
				onOpen={(node) => open(node.path)}
				onRename={(node) => {
					renameFromTree(node).catch(() => undefined);
				}}
				onToggle={toggle}
				onTrash={trashFromTree}
				touch={touch}
			/>
		</div>
	);

	return (
		<PageIconProvider workspace={workspace}>
			<div
				className={cn(
					// The notch and rounded corners of a phone held sideways stay clear.
					"flex h-svh pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]",
					sidebarStyle === "inset" && "md:bg-sidebar"
				)}
				data-sidebar-style={sidebarStyle}
				ref={rootRef}
				style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
			>
				{sidebarHidden ? (
					<div
						aria-hidden="true"
						className="fixed inset-y-0 left-0 z-30 hidden w-3 md:block"
						onPointerEnter={() => setPeek(true)}
					/>
				) : null}
				<aside
					className={asideClass(sidebarStyle, sidebarHidden, peek)}
					data-slot="sidebar"
					data-state={sidebarHidden ? "hidden" : "open"}
					onPointerLeave={() => setPeek(false)}
				>
					{sidebarTop(false)}
					<div className="min-h-0 flex-1 overflow-y-auto">
						{sidebarTree(false)}
					</div>
					{sidebarHidden && !peek ? null : (
						<div
							aria-hidden="true"
							className={cn(
								"absolute inset-y-0 right-0 w-1.5 cursor-col-resize transition-colors duration-100 hover:bg-foreground/10",
								resizing && "bg-foreground/10"
							)}
							onPointerDown={startResize}
						/>
					)}
				</aside>
				<PhonePages onOpenChange={setDrawer} open={drawer}>
					<div className="shrink-0">{sidebarTop(true)}</div>
					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
						{sidebarTree(true)}
					</div>
				</PhonePages>
				<div
					className={pageColumnClass(sidebarStyle, sidebarHidden)}
					data-slot="page-column"
				>
					<BarBlur />
					<header
						className="flex h-11 pointer-coarse:h-12 shrink-0 items-center gap-1 px-2 md:px-3"
						data-tauri-drag-region
					>
						<button
							aria-label="Open pages"
							className={cn(BAR_BUTTON, "md:hidden")}
							onClick={() => setDrawer(true)}
							type="button"
						>
							<MenuIcon className="size-4" />
						</button>
						{sidebarHidden ? (
							<button
								aria-label="Show sidebar"
								className={cn(BAR_BUTTON, "max-md:hidden")}
								onClick={toggleSidebar}
								title={`Show sidebar (${sidebarShortcut()})`}
								type="button"
							>
								<PanelLeftOpenIcon className="size-4" />
							</button>
						) : null}
						<nav
							aria-label="Breadcrumb"
							className="flex min-w-0 flex-1 items-center gap-0.5 text-[13px] text-muted-foreground"
							data-tauri-drag-region
						>
							{trail.map((node, index) => (
								<span
									className={cn(
										"flex min-w-0 items-center gap-1",
										index < trail.length - 1 && "hidden md:flex"
									)}
									key={node.path}
								>
									{index > 0 ? (
										<span className="hidden opacity-50 md:inline">/</span>
									) : null}
									<button
										{...crumbMenuHandlers(node, setCrumbMenu)}
										className={cn(
											"tap-h flex min-w-0 items-center gap-1.5 rounded-full px-2 py-0.5 outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground disabled:hover:bg-transparent disabled:hover:text-muted-foreground",
											LONG_PRESS_CLASS
										)}
										disabled={node.kind !== "page"}
										onClick={() => open(node.path)}
										type="button"
									>
										<CrumbIcon node={node} />
										<span className="truncate">{node.title}</span>
									</button>
								</span>
							))}
						</nav>
						<CrumbMenu
							menu={crumbMenu}
							onClose={() => setCrumbMenu(null)}
							onCreate={(node) => {
								newPage(node).catch(() => undefined);
							}}
							onDuplicate={(node) => {
								duplicateFromTree([node]).catch(() => undefined);
							}}
							onRename={(node) => {
								renameFromTree(node).catch(() => undefined);
							}}
							onTrash={(node) => trashFromTree([node])}
						/>
						<AskButton
							className={BAR_BUTTON}
							onClick={() => setAsking((old) => !old)}
							open={asking}
						/>
						{current ? (
							<TopBarActions
								dictate={dictation}
								onExport={() => setExporting("page")}
								onTrash={() => {
									if (currentPath) {
										moveToTrash([currentPath]).catch(() => undefined);
									}
								}}
								page={current.kind === "page"}
								savedAt={savedAt}
								state={saveState}
							/>
						) : null}
					</header>
					<main
						className="min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)] md:[scrollbar-gutter:stable_both-edges]"
						data-slot="page-scroll"
					>
						{reopenName ? (
							<div className="mx-auto flex max-w-[912px] items-center gap-3 px-5 pt-3 text-sm md:px-24">
								<span className="text-muted-foreground">
									{reopenName} needs your permission again.
								</span>
								<button
									className="rounded-full bg-muted px-3 py-1 font-medium hover:bg-accent"
									onClick={reopen}
									type="button"
								>
									Open {reopenName}
								</button>
							</div>
						) : null}
						{current && currentPath ? (
							<PageView
								childTitles={childTitles}
								flushRef={flushPage}
								focusTitle={newPath === currentPath}
								key={pageEpoch}
								linkPage={linkPage}
								onIconChange={() => {
									scanWorkspace(workspace).then(setTree, () => undefined);
								}}
								onOpenNew={openNew}
								onOpenPath={open}
								onOpenTitle={openTitle}
								onRenamed={onRenamed}
								onSaved={onSaved}
								onSaveState={onSaveState}
								onTreeChange={onTreeChange}
								path={currentPath}
								workspace={workspace}
							/>
						) : (
							<FirstRun
								canOpen={folderSupport}
								label={workspace.label}
								onImport={() => setImporting(true)}
								onImportNotion={() => setImportingNotion(true)}
								onNewPage={() => newPage(null)}
								onOpenFolder={pickFolder}
							/>
						)}
					</main>
				</div>
				<AskPanel
					currentPath={currentPath}
					onOpenChange={setAsking}
					onOpenPage={open}
					open={asking}
					tree={tree}
					workspace={workspace}
				/>
				<CommandPalette
					currentPath={currentPath}
					dictate={current?.kind === "page" && dictation}
					onAsk={() => setAsking(true)}
					onExport={() => setExporting("workspace")}
					onGuide={openGuide}
					onImport={() => setImporting(true)}
					onImportNotion={() => setImportingNotion(true)}
					onNewPage={(title) => newPage(null, title ?? undefined)}
					onOpen={open}
					onOpenChange={setPalette}
					onOpenFolder={folderSupport ? pickFolder : null}
					onOpenSettings={() => setSettings(true)}
					onTrash={trash.length > 0 ? () => setTrashOpen(true) : null}
					open={palette}
					tree={tree}
					workspace={workspace}
				/>
				<SettingsDialog
					onExport={() => {
						setSettings(false);
						setExporting("workspace");
					}}
					onImport={() => {
						setSettings(false);
						setImporting(true);
					}}
					onImportNotion={() => {
						setSettings(false);
						setImportingNotion(true);
					}}
					onOpenChange={setSettings}
					open={settings}
					workspace={workspace}
				/>
				<ExportDialog
					onOpenChange={(next) => {
						if (!next) {
							setExporting(null);
						}
					}}
					open={exporting !== null}
					page={current?.kind === "page" ? current : null}
					startWith={exporting ?? "workspace"}
					workspace={workspace}
				/>
				<TrashDialog
					onDelete={deleteFromTrash}
					onOpenChange={setTrashOpen}
					onRestore={restoreFromTrash}
					open={trashOpen}
					pages={trash}
				/>
				<DictationBar />
				<ImportDialog
					onImported={(first) => {
						// Null right after the import (the tree refreshes behind the result),
						// then the first page when "Open imported pages" is chosen.
						load(workspace, first ?? currentPath ?? undefined);
					}}
					onOpenChange={setImporting}
					open={importing}
					workspace={workspace}
				/>
				<NotionImportDialog
					onImported={(first) => {
						load(workspace, first ?? currentPath ?? undefined);
					}}
					onOpenChange={setImportingNotion}
					open={importingNotion}
					workspace={workspace}
				/>
			</div>
		</PageIconProvider>
	);
}

/** Icon buttons in the top bar: dim until the pointer or the keyboard is on them. */
const BAR_BUTTON =
	"tap flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground/70 outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground md:size-7";

/**
 * The top of the sidebar: the workspace name, which opens the workspace menu,
 * then Search and New page as icon buttons. Everything else lives in the menu.
 */
function SidebarHeader({
	hidden,
	name,
	onExport,
	onGuide,
	onImport,
	onImportNotion,
	onNewPage,
	onOpenFolder,
	onSearch,
	onSettings,
	onToggle,
	onTrash,
	otherFolder,
	touch,
}: {
	hidden: boolean;
	name: string;
	onExport: () => void;
	/** Opens the Getting started page, adding it back when it is gone. */
	onGuide: () => void;
	onImport: () => void;
	onImportNotion: () => void;
	onNewPage: () => void;
	/** Null where the browser cannot open a folder. */
	onOpenFolder: (() => void) | null;
	onSearch: () => void;
	onSettings: () => void;
	onToggle: () => void;
	/** Null while the trash is empty. */
	onTrash: (() => void) | null;
	otherFolder: boolean;
	touch: boolean;
}) {
	const button = cn(
		"tap flex shrink-0 items-center justify-center rounded-full text-muted-foreground/70 outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:bg-sidebar-accent focus-visible:text-foreground",
		touch ? "size-9" : "size-7"
	);
	return (
		<div className="flex items-center p-2" data-tauri-drag-region>
			<DropdownMenu>
				<DropdownMenuTrigger
					className={cn(
						"tap-h flex min-w-0 items-center gap-2 rounded-xl pr-1.5 pl-1 font-medium text-sm outline-none hover:bg-sidebar-accent focus-visible:bg-sidebar-accent data-[popup-open]:bg-sidebar-accent",
						touch ? "h-9" : "h-7"
					)}
				>
					<GroundMark className="size-5 shrink-0" />
					<span className="truncate">{name}</span>
					<ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-56">
					<DropdownMenuItem onClick={onSettings}>
						<SettingsIcon />
						Settings
						{touch ? null : (
							<DropdownMenuShortcut className="tracking-normal">
								{settingsShortcut()}
							</DropdownMenuShortcut>
						)}
					</DropdownMenuItem>
					{onOpenFolder ? (
						<DropdownMenuItem onClick={onOpenFolder}>
							<FolderOpenIcon />
							{otherFolder ? "Open another folder" : "Open a Markdown folder"}
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem onClick={onImport}>
						<UploadIcon />
						Import Markdown
					</DropdownMenuItem>
					<DropdownMenuItem onClick={onImportNotion}>
						<FileArchiveIcon />
						Import from Notion
					</DropdownMenuItem>
					<DropdownMenuItem onClick={onExport}>
						<DownloadIcon />
						Export workspace
					</DropdownMenuItem>
					{onTrash ? (
						<DropdownMenuItem onClick={onTrash}>
							<Trash2Icon />
							Trash
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem onClick={onGuide}>
						<SignpostIcon />
						Getting started
					</DropdownMenuItem>
					<DropdownMenuItem onClick={openDocs}>
						<BookOpenIcon />
						Help and docs
					</DropdownMenuItem>
					<DropdownMenuItem onClick={openSource}>
						<GithubMark />
						Source code on GitHub
					</DropdownMenuItem>
					{touch ? null : (
						<DropdownMenuItem onClick={onToggle}>
							{hidden ? <PanelLeftOpenIcon /> : <PanelLeftCloseIcon />}
							{hidden ? "Keep sidebar open" : "Hide sidebar"}
							<DropdownMenuShortcut className="tracking-normal">
								{sidebarShortcut()}
							</DropdownMenuShortcut>
						</DropdownMenuItem>
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			<span className="ml-auto flex shrink-0 items-center">
				<button
					aria-label="Search"
					className={button}
					onClick={onSearch}
					title={`Search (${paletteShortcut()})`}
					type="button"
				>
					<SearchIcon className="size-4" />
				</button>
				<button
					aria-label="New page"
					className={button}
					onClick={onNewPage}
					title="New page"
					type="button"
				>
					<PlusIcon className="size-4" />
				</button>
			</span>
		</div>
	);
}

const SAVE_LABEL: Record<SaveState, string> = {
	error: "Not saved: the file could not be written",
	saved: "Saved to the Markdown file",
	saving: "Saving",
};

const SAVE_TIME = new Intl.DateTimeFormat(undefined, {
	hour: "numeric",
	minute: "2-digit",
});

/** The page's own emoji in the breadcrumb, on screens wide enough to show the trail. */
function CrumbIcon({ node }: { node: TreeNode }) {
	if (!node.icon) {
		return null;
	}
	return (
		<PageIconGlyph className="hidden size-4 text-sm md:flex" icon={node.icon} />
	);
}

const SAVE_DOT: Record<SaveState, string> = {
	error: "bg-destructive",
	// Saved is the resting state, so it takes no colour.
	saved: "bg-muted-foreground/40",
	saving: "bg-page-yellow",
};

const SAVE_SHORT: Record<SaveState, string> = {
	error: "Not saved",
	saved: "Saved",
	saving: "Saving",
};

/** The pages sidebar on a phone: a bottom drawer, closed once the window widens. */
function PhonePages({
	children,
	onOpenChange,
	open,
}: {
	children: ReactNode;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const phone = usePhone();
	return (
		<Dialog
			description="Open a page, or press and hold one for its actions."
			onOpenChange={onOpenChange}
			open={open && phone}
			title="Pages"
		>
			{children}
		</Dialog>
	);
}

/**
 * The right end of the top bar. A page gets dictation, the save dot and the
 * `...` menu; a folder only the save dot.
 */
function TopBarActions({
	dictate,
	onExport,
	onTrash,
	page,
	savedAt,
	state,
}: {
	dictate: boolean;
	onExport: () => void;
	onTrash: () => void;
	page: boolean;
	savedAt: Date | null;
	state: SaveState;
}) {
	if (!page) {
		return <SaveDot savedAt={savedAt} state={state} />;
	}
	return (
		<>
			{dictate ? <DictateButton /> : null}
			<SaveDot className="hidden md:flex" savedAt={savedAt} state={state} />
			<DropdownMenu>
				<DropdownMenuTrigger aria-label="Page actions" className={BAR_BUTTON}>
					<MoreHorizontalIcon className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-44">
					<DropdownMenuItem onClick={onExport}>
						<DownloadIcon />
						Export
					</DropdownMenuItem>
					<DropdownMenuItem onClick={onTrash}>
						<Trash2Icon />
						Move to trash
					</DropdownMenuItem>
					<SaveLine savedAt={savedAt} state={state} />
				</DropdownMenuContent>
			</DropdownMenu>
		</>
	);
}

/** The save state in the top bar: before the page menu, bar only from `md`. */
function SaveDot({
	className,
	savedAt,
	state,
}: {
	className?: string;
	savedAt: Date | null;
	state: SaveState;
}) {
	const label =
		state === "saved" && savedAt
			? `${SAVE_LABEL.saved} at ${SAVE_TIME.format(savedAt)}`
			: SAVE_LABEL[state];
	return (
		<span
			aria-label={label}
			className={cn(
				"flex size-9 shrink-0 items-center justify-center md:size-7",
				className
			)}
			role="status"
			title={label}
		>
			<span className={cn("size-1.5 rounded-full", SAVE_DOT[state])} />
		</span>
	);
}

/** On phones the save state is the last line of the page menu, not a bar dot. */
function SaveLine({
	savedAt,
	state,
}: {
	savedAt: Date | null;
	state: SaveState;
}) {
	const label =
		state === "saved" && savedAt
			? `${SAVE_SHORT.saved} at ${SAVE_TIME.format(savedAt)}`
			: SAVE_SHORT[state];
	return (
		<div
			className="flex h-9 items-center gap-2 px-2 text-muted-foreground text-xs md:hidden"
			role="status"
		>
			<span className="flex size-4 shrink-0 items-center justify-center">
				<span className={cn("size-1.5 rounded-full", SAVE_DOT[state])} />
			</span>
			{label}
		</div>
	);
}

function FirstRun({
	canOpen,
	label,
	onImport,
	onImportNotion,
	onNewPage,
	onOpenFolder,
}: {
	canOpen: boolean;
	label: string;
	onImport: () => void;
	onImportNotion: () => void;
	onNewPage: () => void;
	onOpenFolder: () => void;
}) {
	return (
		<div className="flex min-h-full items-center justify-center px-5 py-10">
			<div className="flex w-full max-w-[280px] flex-col gap-3">
				<GroundMark className="ml-2 size-8" />
				<div className="flex flex-col gap-px">
					<FirstRunRow icon={<PlusIcon />} onClick={onNewPage}>
						New page
					</FirstRunRow>
					{canOpen ? (
						<FirstRunRow icon={<FolderOpenIcon />} onClick={onOpenFolder}>
							Open a Markdown folder
						</FirstRunRow>
					) : null}
					<FirstRunRow icon={<UploadIcon />} onClick={onImport}>
						Import Markdown
					</FirstRunRow>
					<FirstRunRow icon={<FileArchiveIcon />} onClick={onImportNotion}>
						Import from Notion
					</FirstRunRow>
				</div>
				<p className="m-0 px-2 text-[13px] text-muted-foreground/70">
					Saved as Markdown in {label}
				</p>
			</div>
		</div>
	);
}

function FirstRunRow({
	children,
	icon,
	onClick,
}: {
	children: ReactNode;
	icon: ReactNode;
	onClick: () => void;
}) {
	return (
		<button
			className="flex h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-left text-muted-foreground text-sm outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground md:h-9 [&_svg]:size-4"
			onClick={onClick}
			type="button"
		>
			{icon}
			{children}
		</button>
	);
}
