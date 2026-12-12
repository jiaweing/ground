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
	PlusIcon,
	SearchIcon,
	SettingsIcon,
	UploadIcon,
} from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { CommandPalette, paletteShortcut } from "@/components/command-palette";
import { ExportDialog } from "@/components/export-dialog";
import { ImportDialog } from "@/components/import-dialog";
import { PageTree } from "@/components/page-tree";
import { PageView, type SaveState } from "@/components/page-view";
import { SettingsDialog, settingsShortcut } from "@/components/settings-dialog";
import { indexPage, startSearchModel, syncIndex } from "@/lib/semantic";
import { useSidebarStyle } from "@/lib/sidebar-style";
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
					"flex items-center gap-2 px-2 font-medium text-sm",
					touch ? "h-9" : "h-7"
				)}
			>
				{/* biome-ignore lint/performance/noImgElement: static export serves the icon as a file */}
				<img
					alt=""
					className="size-5 rounded-sm"
					height={20}
					src="/ground-icon.png"
					width={20}
				/>
				<span className="truncate">
					{workspace.local ? workspace.label : "Ground"}
				</span>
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
		>
			<aside
				className={cn(
					"hidden w-[248px] shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex",
					sidebarStyle === "floating" &&
						"md:my-2 md:ml-2 md:overflow-hidden md:rounded-xl md:shadow-md md:ring-1 md:ring-foreground/10"
				)}
				data-slot="sidebar"
			>
				{sidebarTop(false)}
				<div className="min-h-0 flex-1 overflow-y-auto">
					{sidebarTree(false)}
				</div>
				{sidebarBottom(false)}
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
				className={cn(
					"flex min-w-0 flex-1 flex-col bg-background",
					sidebarStyle === "inset" &&
						"md:my-2 md:mr-2 md:overflow-hidden md:rounded-xl md:shadow-sm md:ring-1 md:ring-foreground/10"
				)}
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
					{current?.kind === "page" ? (
						<DropdownMenu>
							<DropdownMenuTrigger
								aria-label="Page actions"
								className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:bg-accent md:size-7"
							>
								<MoreHorizontalIcon className="size-4" />
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" className="w-44">
								<DropdownMenuItem onClick={() => setExporting("page")}>
									<DownloadIcon />
									Export
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					) : null}
					{current ? <SaveDot savedAt={savedAt} state={saveState} /> : null}
				</header>
				<main className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable_both-edges]">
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
				"group flex w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-sidebar-accent [&_svg]:size-4 [&_svg]:text-muted-foreground",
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

function SaveDot({
	savedAt,
	state,
}: {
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
			className="flex size-9 items-center justify-center"
			role="status"
			title={label}
		>
			<span
				className={cn(
					"size-1.5 rounded-full",
					state === "saved" && "bg-brand",
					state === "saving" && "bg-page-yellow",
					state === "error" && "bg-destructive"
				)}
			/>
		</span>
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
				{/* biome-ignore lint/performance/noImgElement: static export serves the icon as a file */}
				<img alt="Ground" height={48} src="/ground-icon.png" width={48} />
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
