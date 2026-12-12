"use client";

import { Drawer } from "@ground/ui/components/drawer";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import {
	DownloadIcon,
	FileTextIcon,
	FolderIcon,
	FolderOpenIcon,
	MenuIcon,
	MoreHorizontalIcon,
	PanelLeftCloseIcon,
	PanelLeftOpenIcon,
	PlusIcon,
	SearchIcon,
	SettingsIcon,
	UploadIcon,
} from "lucide-react";
import {
	type CSSProperties,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { CommandPalette, paletteShortcut } from "@/components/command-palette";
import {
	DictateButton,
	DictationBar,
	useCanDictate,
} from "@/components/dictation";
import { ExportDialog } from "@/components/export-dialog";
import { GroundMark } from "@/components/ground-mark";
import { ImportDialog } from "@/components/import-dialog";
import { PageTree } from "@/components/page-tree";
import { PageView, type SaveState } from "@/components/page-view";
import { SettingsDialog, settingsShortcut } from "@/components/settings-dialog";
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
	openFolder,
	reopenFolder,
	scanWorkspace,
	startWorkspace,
	type TreeNode,
	type Workspace,
} from "@/lib/workspace";

const LAST_PAGE_KEY = "ground:last-page";
const EXPANDED_KEY = "ground:expanded";
const SIDEBAR_WIDTH_KEY = "ground:sidebar-width";
const SIDEBAR_HIDDEN_KEY = "ground:sidebar-hidden";
const SIDEBAR_WIDTH = 248;
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 400;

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

const storageKey = (base: string, workspace: Workspace) =>
	`${base}:${workspace.local ? workspace.label : ""}`;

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
		"relative hidden w-[var(--sidebar-width)] shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex",
		(style === "floating" || hidden) &&
			"md:overflow-hidden md:rounded-xl md:shadow-md md:ring-1 md:ring-foreground/10",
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
			"md:my-2 md:mr-2 md:overflow-hidden md:rounded-xl md:shadow-sm md:ring-1 md:ring-foreground/10",
		style === "inset" && hidden && "md:ml-2"
	);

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
	const sidebarStyle = useSidebarStyle();
	const [saveState, setSaveState] = useState<SaveState>("saved");
	const [savedAt, setSavedAt] = useState<Date | null>(null);
	const [newPath, setNewPath] = useState<string | null>(null);
	const [folderSupport, setFolderSupport] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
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

	const load = useCallback(async (next: Workspace, openPath?: string) => {
		const nodes = await scanWorkspace(next);
		const saved =
			openPath ?? localStorage.getItem(storageKey(LAST_PAGE_KEY, next));
		const start = (saved && findPath(nodes, saved)?.at(-1)) || firstPage(nodes);
		const opened: string[] = JSON.parse(
			localStorage.getItem(storageKey(EXPANDED_KEY, next)) ?? "[]"
		);
		setWorkspace(next);
		setTree(nodes);
		setExpanded(new Set(opened));
		setCurrentPath(start?.kind === "page" ? start.path : null);
	}, []);

	useEffect(() => {
		setFolderSupport(canOpenFolder());
		startSearchModel().catch(() => undefined);
		startWorkspace().then(
			(startup) => {
				if (startup.kind === "reopen") {
					setReopenName(startup.name);
					return load(startup.fallback);
				}
				return load(startup.workspace);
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

	const open = (path: string) => {
		setCurrentPath(path);
		setDrawer(false);
	};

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
		const path = await createPage(workspace, parent, title);
		if (parent) {
			setExpanded((old) => new Set([...old, parent.path]));
		}
		setNewPath(path);
		await load(workspace, path);
		setDrawer(false);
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

	const onRenamed = useCallback(
		(_from: string, to: string) => {
			if (workspace) {
				load(workspace, to);
			}
		},
		[workspace, load]
	);

	const openTitle = useCallback(
		(title: string) => {
			const node = tree ? findTitle(tree, title) : null;
			if (node) {
				setCurrentPath(node.path);
			}
		},
		[tree]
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
			<main className="flex h-svh items-center justify-center px-5 text-muted-foreground">
				{problem}
			</main>
		);
	}
	if (!(workspace && tree)) {
		return <main className="h-svh" />;
	}

	const sidebarTop = (touch: boolean) => (
		<div className="flex flex-col gap-px p-2">
			<div
				className={cn(
					"group/top flex items-center gap-2 px-2 font-medium text-sm",
					touch ? "h-9" : "h-7 pr-1"
				)}
			>
				<GroundMark className="size-5 shrink-0" />
				<span className="truncate">
					{workspace.local ? workspace.label : "Ground"}
				</span>
				{touch ? null : (
					<button
						aria-label={sidebarHidden ? "Keep sidebar open" : "Hide sidebar"}
						className="ml-auto flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none hover:bg-sidebar-accent focus-visible:bg-sidebar-accent focus-visible:opacity-100 group-hover/top:opacity-100"
						onClick={toggleSidebar}
						title={`${sidebarHidden ? "Keep sidebar open" : "Hide sidebar"} (${sidebarShortcut()})`}
						type="button"
					>
						{sidebarHidden ? (
							<PanelLeftOpenIcon className="size-4" />
						) : (
							<PanelLeftCloseIcon className="size-4" />
						)}
					</button>
				)}
			</div>
			<SidebarButton
				icon={<SearchIcon />}
				onClick={() => {
					setDrawer(false);
					setPalette(true);
				}}
				shortcut={paletteShortcut()}
				touch={touch}
			>
				Search
			</SidebarButton>
			<SidebarButton
				icon={<SettingsIcon />}
				onClick={() => {
					setDrawer(false);
					setSettings(true);
				}}
				shortcut={settingsShortcut()}
				touch={touch}
			>
				Settings
			</SidebarButton>
			<SidebarButton
				icon={<PlusIcon />}
				onClick={() => newPage(null)}
				touch={touch}
			>
				New page
			</SidebarButton>
		</div>
	);

	const sidebarTree = (touch: boolean) => (
		<div className="px-2 pb-2">
			<p className="m-0 flex h-6 items-center px-2 font-medium text-muted-foreground text-xs">
				Pages
			</p>
			{tree.length > 0 ? (
				<PageTree
					currentPath={currentPath}
					expanded={expanded}
					nodes={tree}
					onCreate={(parent) => newPage(parent)}
					onOpen={(node) => open(node.path)}
					onToggle={toggle}
					touch={touch}
				/>
			) : (
				<SidebarButton muted onClick={() => newPage(null)} touch={touch}>
					New page
				</SidebarButton>
			)}
		</div>
	);

	const sidebarBottom = (touch: boolean) =>
		folderSupport ? (
			<div className="p-2">
				<SidebarButton
					icon={<FolderOpenIcon />}
					onClick={pickFolder}
					touch={touch}
				>
					{workspace.local ? "Open another folder" : "Open a Markdown folder"}
				</SidebarButton>
			</div>
		) : null;

	return (
		<div
			className={cn("flex h-svh", sidebarStyle === "inset" && "md:bg-sidebar")}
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
				{sidebarBottom(false)}
				{sidebarHidden ? null : (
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
			<Drawer
				footer={sidebarBottom(true)}
				header={sidebarTop(true)}
				label="Pages"
				onClose={() => setDrawer(false)}
				open={drawer}
			>
				{sidebarTree(true)}
			</Drawer>
			<div
				className={pageColumnClass(sidebarStyle, sidebarHidden)}
				data-slot="page-column"
			>
				<header className="flex h-11 shrink-0 items-center gap-1 px-2 md:px-3">
					<button
						aria-label="Open pages"
						className="flex size-9 items-center justify-center rounded-md hover:bg-accent md:hidden"
						onClick={() => setDrawer(true)}
						type="button"
					>
						<MenuIcon className="size-5" />
					</button>
					{sidebarHidden ? (
						<button
							aria-label="Show sidebar"
							className="hidden size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent md:flex"
							onClick={toggleSidebar}
							title={`Show sidebar (${sidebarShortcut()})`}
							type="button"
						>
							<PanelLeftOpenIcon className="size-4" />
						</button>
					) : null}
					<nav
						aria-label="Breadcrumb"
						className="flex min-w-0 flex-1 items-center gap-1 text-sm"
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
									<span className="hidden text-muted-foreground md:inline">
										/
									</span>
								) : null}
								<button
									className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-accent disabled:hover:bg-transparent"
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
					{current ? (
						<TopBarActions
							dictate={dictation}
							onExport={() => setExporting("page")}
							page={current.kind === "page"}
							savedAt={savedAt}
							state={saveState}
						/>
					) : null}
				</header>
				<main className="min-h-0 flex-1 overflow-y-auto md:[scrollbar-gutter:stable_both-edges]">
					{reopenName ? (
						<div className="mx-auto flex max-w-[912px] items-center gap-3 px-5 pt-3 text-sm md:px-24">
							<span className="text-muted-foreground">
								{reopenName} needs your permission again.
							</span>
							<button
								className="rounded-md bg-muted px-2.5 py-1 font-medium hover:bg-accent"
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
							focusTitle={newPath === currentPath}
							onOpenTitle={openTitle}
							onRenamed={onRenamed}
							onSaved={onSaved}
							onSaveState={onSaveState}
							path={currentPath}
							workspace={workspace}
						/>
					) : (
						<FirstRun
							canOpen={folderSupport}
							label={workspace.label}
							onImport={() => setImporting(true)}
							onNewPage={() => newPage(null)}
							onOpenFolder={pickFolder}
						/>
					)}
				</main>
			</div>
			<CommandPalette
				currentPath={currentPath}
				dictate={current?.kind === "page" && dictation}
				onExport={() => setExporting("workspace")}
				onImport={() => setImporting(true)}
				onNewPage={(title) => newPage(null, title ?? undefined)}
				onOpen={open}
				onOpenChange={setPalette}
				onOpenSettings={() => setSettings(true)}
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
		</div>
	);
}

function SidebarButton({
	children,
	icon,
	muted,
	onClick,
	shortcut,
	touch,
}: {
	children: ReactNode;
	icon?: ReactNode;
	muted?: boolean;
	onClick: () => void;
	shortcut?: string;
	touch: boolean;
}) {
	return (
		<button
			className={cn(
				"group flex w-full items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:bg-sidebar-accent [&_svg]:size-4 [&_svg]:text-muted-foreground",
				touch ? "h-9" : "h-7",
				muted && "text-muted-foreground"
			)}
			onClick={onClick}
			type="button"
		>
			{icon ? (
				<span className="flex size-5 shrink-0 items-center justify-center">
					{icon}
				</span>
			) : null}
			{children}
			{shortcut && !touch ? (
				<span className="ml-auto text-muted-foreground text-xs opacity-0 group-hover:opacity-100">
					{shortcut}
				</span>
			) : null}
		</button>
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

/** The page's icon in the breadcrumb, on screens wide enough to show the trail. */
function CrumbIcon({ node }: { node: TreeNode }) {
	const Icon = node.kind === "folder" ? FolderIcon : FileTextIcon;
	return (
		<span className="hidden size-4 shrink-0 items-center justify-center md:flex">
			{node.icon && !node.icon.includes("/") ? (
				<span className="text-sm leading-none">{node.icon}</span>
			) : (
				<Icon className="size-4 text-muted-foreground" />
			)}
		</span>
	);
}

const SAVE_DOT: Record<SaveState, string> = {
	error: "bg-destructive",
	saved: "bg-brand",
	saving: "bg-page-yellow",
};

const SAVE_SHORT: Record<SaveState, string> = {
	error: "Not saved",
	saved: "Saved",
	saving: "Saving",
};

/**
 * The right end of the top bar. A page gets dictation, the save dot and the
 * `...` menu; a folder only the save dot.
 */
function TopBarActions({
	dictate,
	onExport,
	page,
	savedAt,
	state,
}: {
	dictate: boolean;
	onExport: () => void;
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
				<DropdownMenuTrigger
					aria-label="Page actions"
					className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:bg-accent md:size-7"
				>
					<MoreHorizontalIcon className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-44">
					<DropdownMenuItem onClick={onExport}>
						<DownloadIcon />
						Export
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
	onNewPage,
	onOpenFolder,
}: {
	canOpen: boolean;
	label: string;
	onImport: () => void;
	onNewPage: () => void;
	onOpenFolder: () => void;
}) {
	return (
		<div className="flex min-h-full items-center justify-center px-5 py-10">
			<div className="flex w-full max-w-[400px] flex-col items-center gap-4 text-center">
				<GroundMark className="size-12" />
				<h1 className="font-semibold text-2xl">Start your workspace</h1>
				<div className="flex w-full flex-col gap-2">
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
				</div>
				<p className="m-0 text-[13px] text-muted-foreground">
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
			className="flex h-12 w-full items-center gap-3 rounded-md bg-muted px-4 text-left font-medium text-sm hover:bg-accent [&_svg]:size-4"
			onClick={onClick}
			type="button"
		>
			{icon}
			{children}
		</button>
	);
}
