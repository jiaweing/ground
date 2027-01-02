"use client";

import { fileKindOf } from "@ground/core/files/kinds";
import { dirname, relativePath, resolvePath } from "@ground/core/files/paths";
import type { DraggedBlocks } from "@ground/editor/lib/page-drag";
import { FileIcon } from "@ground/editor/react/file-icon";
import type { PageLink } from "@ground/editor/react/ground-editor";
import {
	decodeLocalPath,
	encodeLocalPath,
	isExternalUrl,
	isNoteLink,
	noteLinkTarget,
} from "@ground/markdown/urls";
import { Dialog } from "@ground/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { usePhone } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import {
	BookOpenIcon,
	BugIcon,
	ChevronDownIcon,
	DownloadIcon,
	FileArchiveIcon,
	FolderPlusIcon,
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
	type Dispatch,
	type MouseEvent,
	type ReactNode,
	type RefObject,
	type SetStateAction,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import {
	AskPanel,
	CommandPalette,
	changes,
	ExportDialog,
	ImportDialog,
	NotionImportDialog,
	SettingsDialog,
	semantic,
	TrashDialog,
} from "@/components/app-parts";
import { AskButton } from "@/components/ask-button";
import {
	DictateButton,
	DictationBar,
	useCanDictate,
} from "@/components/dictation";
import { fileActions } from "@/components/file-menu";
import { FileView } from "@/components/file-view";
import { GithubMark } from "@/components/github-mark";
import { GroundMark } from "@/components/ground-mark";
import { PageArea } from "@/components/page-area";
import { PageIconGlyph, PageIconProvider } from "@/components/page-icon";
import { type MenuAnchor, PageMenu, pointAnchor } from "@/components/page-menu";
import { PageTree } from "@/components/page-tree";
import type { SaveState } from "@/components/page-view";
import { PagesViewMenu } from "@/components/pages-view-menu";
import { PluginSlot } from "@/components/plugin-slot";
import { SidebarSections } from "@/components/sidebar-sections";
import { WorkspaceIcon, WorkspaceName } from "@/components/workspace-name";
import { entryInUrl, pageInUrl, showInUrl } from "@/lib/address";
import { afterStart, pageShown } from "@/lib/after-start";
import { useSyncWatch } from "@/lib/computer-parts";
import { GUIDE_PATH } from "@/lib/first-visit";
import { onFolderChange } from "@/lib/folder-changes";
import { openDocs, openLink, openSource } from "@/lib/help";
import { LONG_PRESS_CLASS, longPress } from "@/lib/long-press";
import {
	EXPANDED_KEY,
	guide,
	isRenamed,
	LAST_PAGE_KEY,
	movedPath,
	nodeAt,
	noteRename,
	type Pages,
	pathNow,
	readPages,
	readTrash,
	storageKey,
} from "@/lib/open-pages";
import type { DropPlace } from "@/lib/page-moves";
import { findPath } from "@/lib/page-rows";
import { pageSaved } from "@/lib/plugins/state";
import { followMoves, rememberRecent } from "@/lib/recent";
import { rememberPages } from "@/lib/remembered-pages";
import { openReport } from "@/lib/report-dialog";
import {
	paletteShortcut,
	settingsShortcut,
	sidebarShortcut,
} from "@/lib/shortcuts";
import {
	asideClass,
	pageColumnClass,
	type SidebarLayout,
} from "@/lib/sidebar-layout";
import { useSidebarStyle } from "@/lib/sidebar-style";
import { useSyncNote } from "@/lib/sync-note";
import {
	findFile,
	openFileOf,
	scanTrash,
	scanWorkspace,
	subpageTitles,
	type TreeNode,
	trashedPages,
	type Workspace,
} from "@/lib/workspace";
import type { WorkspaceEntry } from "@/lib/workspaces";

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

/** The paths of all pages. */
const pagePaths = (nodes: TreeNode[]): string[] =>
	nodes.flatMap(({ children, kind, path }) => [
		...(kind === "page" ? [path] : []),
		...pagePaths(children),
	]);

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

/**
 * Ctrl K opens and closes search from anywhere, before the editor sees it,
 * and Ctrl , opens Settings. Cmd on a Mac.
 */
const useWindowKeys = (
	setPalette: Dispatch<SetStateAction<boolean>>,
	setSettings: Dispatch<SetStateAction<boolean>>
) => {
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (!(event.metaKey || event.ctrlKey)) {
				return;
			}
			const search = event.key.toLowerCase() === "k" && !event.altKey;
			if (!search && event.key !== ",") {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			if (search) {
				setPalette((shown) => !shown);
			} else {
				setPalette(false);
				setSettings(true);
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [setPalette, setSettings]);
};

/**
 * Picks up pages added, renamed or removed in another app when the window is
 * back in front, by sync while it is, and right after the start when the list is
 * from last time. `loads` counts newer reads, which win. Says whether the folder
 * was read.
 */
const useRescan = (
	workspace: Workspace,
	loads: RefObject<number>,
	remembered: boolean,
	onFound: (nodes: TreeNode[]) => void
): boolean => {
	const [read, setRead] = useState(!remembered);
	useEffect(() => {
		let scanning = false;
		let again = false;
		let closed = false;
		const rescan = () => {
			again = scanning;
			if (scanning || closed || document.visibilityState !== "visible") {
				return;
			}
			scanning = true;
			const turn = loads.current;
			scanWorkspace(workspace)
				.then(
					(nodes) => {
						if (turn === loads.current) {
							onFound(nodes);
						}
					},
					() => undefined
				)
				.finally(() => {
					scanning = false;
					setRead(true);
					if (again) {
						rescan();
					}
				});
		};
		if (remembered) {
			afterStart(() => {
				if (!closed) {
					rescan();
				}
			});
		}
		const stop = onFolderChange(rescan);
		window.addEventListener("focus", rescan);
		document.addEventListener("visibilitychange", rescan);
		return () => {
			closed = true;
			stop();
			window.removeEventListener("focus", rescan);
			document.removeEventListener("visibilitychange", rescan);
		};
	}, [workspace, loads, remembered, onFound]);
	return read;
};

/** Has search by meaning read a saved page again. */
const indexLater = (workspace: Workspace, path: string, text: string): void => {
	semantic
		.load()
		.then(({ indexPage }) => indexPage(workspace, path, text))
		.catch(() => undefined);
};

/**
 * One open workspace: a folder of Markdown pages, the page tree and the
 * editor. Another workspace gets its own view (ground-app.tsx).
 */
export function WorkspaceView({
	arrive,
	blocked,
	entries,
	entry,
	flushPage,
	layout,
	onOpenFolder,
	onRemoveWorkspace,
	onSwitchWorkspace,
	pages,
	standIn,
	stayed,
	workspace,
}: {
	/** Whether opening it is a step in the browser's history. */
	arrive: "push" | "replace";
	/** A folder that needs permission again. */
	blocked: WorkspaceEntry | null;
	entries: WorkspaceEntry[];
	/** This workspace in `entries`. */
	entry: WorkspaceEntry;
	/** Saves the open page, for what must wait for it. */
	flushPage: RefObject<(() => Promise<void>) | null>;
	layout: SidebarLayout;
	/** Null where the browser cannot open a folder. */
	onOpenFolder: (() => void) | null;
	onRemoveWorkspace: (entry: WorkspaceEntry) => void;
	onSwitchWorkspace: (entry: WorkspaceEntry) => void;
	/** What it opens with. */
	pages: Pages;
	/** Shown in place of a workspace that did not open, which keeps the address. */
	standIn: boolean;
	/** Changes when another workspace did not open and this one stayed. */
	stayed: number;
	workspace: Workspace;
}) {
	const [tree, setTree] = useState(pages.nodes);
	const [currentPath, setCurrentPath] = useState(pages.start);
	const [expanded, setExpanded] = useState(() => new Set(pages.expanded));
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
	const [trash, setTrash] = useState(pages.trash);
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
	/** Bumped when the sidebar changed the open page's file, so it reads it again. */
	const [pageEpoch, setPageEpoch] = useState(0);
	const dictation = useCanDictate();
	const {
		leavePeek,
		peek,
		resizing,
		rootRef,
		setPeek,
		sidebarHidden,
		sidebarWidth,
		startResize,
		toggleSidebar,
	} = layout;

	/** Counts the reads below, so an older one never replaces a newer tree. */
	const loads = useRef(0);
	const load = useCallback(
		async (openPath?: string, reread = false) => {
			loads.current += 1;
			const next = await readPages(workspace, { asked: openPath });
			setTree(next.nodes);
			setTrash(next.trash);
			setExpanded(new Set(next.expanded));
			setCurrentPath(next.start);
			if (reread) {
				setPageEpoch((count) => count + 1);
			}
		},
		[workspace]
	);

	// A page that another device renamed or moved stays open at its new place, and
	// one that is gone makes room for the first page.
	const openId = useRef<string | null>(null);
	const shownNow = useRef({ currentPath, tree });
	useEffect(() => {
		shownNow.current = { currentPath, tree };
	}, [currentPath, tree]);
	const onFound = useCallback(
		async (nodes: TreeNode[]) => {
			const before = shownNow.current;
			const from = before.currentPath;
			if (!from || nodeAt(nodes, from)) {
				setTree(nodes);
				return;
			}
			const known = new Set(pagePaths(before.tree));
			const added = pagePaths(nodes).filter((path) => !known.has(path));
			const turn = loads.current;
			const to = openId.current
				? await changes
						.load()
						.then(({ pageWithId }) =>
							pageWithId(workspace, added, openId.current ?? "")
						)
				: null;
			if (turn !== loads.current) {
				return;
			}
			if (!to) {
				await load();
				return;
			}
			noteRename(workspace.id, from, to);
			followMoves(workspace, from, to);
			setTree(nodes);
			setExpanded(
				(old) => new Set([...old].map((path) => movedPath(path, from, to)))
			);
			setCurrentPath(to);
		},
		[workspace, load]
	);
	const look = useCallback(
		(nodes: TreeNode[]) => {
			onFound(nodes).catch(() => setTree(nodes));
			readTrash(workspace).then(setTrash, () => undefined);
		},
		[onFound, workspace]
	);
	const read = useRescan(workspace, loads, pages.remembered, look);
	useEffect(() => {
		if (!pages.remembered) {
			return;
		}
		afterStart(() => {
			readTrash(workspace).then((found) =>
				setTrash((old) => (old === pages.trash ? found : old))
			);
		});
	}, [workspace, pages]);

	// For the next time this workspace opens.
	useEffect(() => {
		let current = true;
		afterStart(() => {
			if (current) {
				rememberPages(workspace.id, { nodes: tree, trash }).catch(
					() => undefined
				);
			}
		});
		return () => {
			current = false;
		};
	}, [workspace, tree, trash]);
	useWindowKeys(setPalette, setSettings);
	useSyncWatch(entry.id);

	// Keep search by meaning in step with pages added, renamed or removed.
	useEffect(() => {
		if (tree && read) {
			afterStart(() => {
				semantic
					.load()
					.then(({ syncIndex }) => syncIndex(workspace))
					.catch(() => undefined);
			});
		}
	}, [workspace, tree, read]);

	// The Default search model downloads and indexes by itself once there is
	// more to search than the guide.
	const hasOwnPages = tree.some(({ path }) => path !== GUIDE_PATH);
	useEffect(() => {
		if (hasOwnPages) {
			afterStart(() => {
				semantic
					.load()
					.then(({ autoStartModel }) => autoStartModel(workspace))
					.catch(() => undefined);
			});
		}
	}, [workspace, hasOwnPages]);

	const onSaved = useCallback(
		(path: string, text: string) => {
			indexLater(workspace, path, text);
			pageSaved();
		},
		[workspace]
	);

	useEffect(() => {
		if (currentPath) {
			localStorage.setItem(storageKey(LAST_PAGE_KEY, workspace), currentPath);
			rememberRecent(workspace, currentPath);
		}
	}, [workspace, currentPath]);

	useEffect(() => {
		localStorage.setItem(
			storageKey(EXPANDED_KEY, workspace),
			JSON.stringify([...expanded])
		);
	}, [workspace, expanded]);

	const trail = useMemo(
		() => (currentPath ? (nodeAt(tree, currentPath) ?? []) : []),
		[tree, currentPath]
	);
	const current = trail.at(-1) ?? null;
	const file = openFileOf(current);

	// A page says so itself, once it has been read.
	useEffect(() => {
		if (file || !current) {
			pageShown();
		}
	}, [file, current]);
	const childTitles = useMemo(() => subpageTitles(current), [current]);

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
	const open = useCallback(
		async (path: string) => {
			lastMove.current = null;
			await flushPage.current?.();
			const move = lastMove.current as { from: string; to: string } | null;
			setCurrentPath(move ? movedPath(path, move.from, move.to) : path);
			setDrawer(false);
		},
		[flushPage]
	);

	// Each page opened is a step in the browser's history: Back and Forward go
	// between pages, and the address keeps the page for a reload. A page that
	// only moved, by a rename, takes the place of its old address.
	/** Set by Back and Forward: the page they open is already in the address. */
	const historyMode = useRef<"push" | "replace">("push");
	const shown = useRef<{ path: string | null } | null>(null);
	/** Left out while there is one workspace, or while this one stands in for another. */
	const inUrl = standIn || entries.length < 2 ? null : entry.id;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `stayed` says the address may be another workspace's
	useEffect(() => {
		const before = shown.current;
		let mode = before ? historyMode.current : arrive;
		if (
			before &&
			(before.path === null ||
				currentPath === null ||
				before.path === currentPath ||
				isRenamed(entry.id, before.path, currentPath))
		) {
			mode = "replace";
		}
		shown.current = { path: currentPath };
		historyMode.current = "push";
		showInUrl(currentPath, inUrl, mode);
	}, [arrive, currentPath, entry.id, inUrl, stayed]);

	useEffect(() => {
		const onPopState = () => {
			const to = entryInUrl(entries);
			if (to && to.id !== entry.id) {
				// That workspace opens (ground-app.tsx).
				return;
			}
			const asked = pageInUrl();
			const path = to && asked ? pathNow(entry.id, asked) : null;
			const node = path ? nodeAt(tree, path)?.at(-1) : undefined;
			if (!(path && node) || node.kind === "folder") {
				// The page is gone: the address shows the open page again.
				showInUrl(currentPath, inUrl, "replace");
				return;
			}
			showInUrl(path, inUrl, "replace");
			if (path !== currentPath) {
				historyMode.current = "replace";
				open(path);
			}
		};
		window.addEventListener("popstate", onPopState);
		return () => window.removeEventListener("popstate", onPopState);
	}, [currentPath, entries, entry.id, inUrl, open, tree]);

	const onSaveState = useCallback((state: SaveState) => {
		setSaveState(state);
		if (state === "saved") {
			setSavedAt(new Date());
		}
	}, []);

	const newPage = async (parent: TreeNode | null, title?: string) => {
		// Saves the open page first: a subpage is added to its parent's body.
		await flushPage.current?.();
		const { createPage } = await changes.load();
		const { path } = await createPage(workspace, parent, title);
		if (parent) {
			setExpanded((old) => new Set([...old, parent.path]));
		}
		setNewPath(path);
		await load(path);
		setDrawer(false);
	};

	// A subpage made from the editor's slash menu: the tree shows it and it opens.
	const openNew = async (path: string) => {
		if (currentPath) {
			setExpanded((old) => new Set([...old, currentPath]));
		}
		setNewPath(path);
		await load(path);
	};

	/**
	 * Saves the open page, a pending rename included, and returns the tree as
	 * the files are now, with `at` giving a path's place after that rename.
	 */
	const settle = async (): Promise<{
		at: (path: string) => string;
		nodes: TreeNode[];
	}> => {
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
		if (paths.length === 0) {
			return;
		}
		const targets = paths.map(settled.at);
		const opened = currentPath ? settled.at(currentPath) : "";
		const { above, holding } = leavingPage(settled.nodes, targets, opened);
		const { restoreAll, trashPage } = await changes.load();
		const trashed: string[] = [];
		for (const target of targets) {
			// biome-ignore lint/performance/noAwaitInLoops: one at a time, so two pages never take the same name in the trash
			trashed.push(await trashPage(workspace, target));
		}
		setNewPath(null);
		await load(holding ? above : opened, true);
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
							.then((restored) => load(restored, true))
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
		const path = settled.at(node.path);
		setNewPath(path);
		setCurrentPath(path);
		setPageEpoch((count) => count + 1);
		setDrawer(false);
	};

	// Opens the guide, writing it first when it is not in the workspace.
	const openGuide = async () => {
		const settled = await settle();
		try {
			if (!findPath(settled.nodes, GUIDE_PATH)) {
				await guide.load().then(({ writeGuide }) => writeGuide(workspace));
			}
			setNewPath(null);
			await load(GUIDE_PATH, true);
			setDrawer(false);
		} catch {
			toast.error("The guide could not be added.");
		}
	};

	// Each copy, with its subpages, goes beside its page. One copy opens;
	// after copying several, the open page stays open.
	const duplicateFromTree = async (nodes: TreeNode[]) => {
		const settled = await settle();
		if (nodes.length === 0) {
			return;
		}
		try {
			const { duplicatePage } = await changes.load();
			const copies: string[] = [];
			for (const node of nodes) {
				// biome-ignore lint/performance/noAwaitInLoops: one at a time, so two copies never take the same name
				copies.push(await duplicatePage(workspace, settled.at(node.path)));
			}
			const opened = currentPath ? settled.at(currentPath) : undefined;
			setNewPath(null);
			await load(copies.length === 1 ? copies[0] : opened, true);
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
		let opened = currentPath ? settled.at(currentPath) : undefined;
		try {
			const { dropAll } = await changes.load();
			const moved = await dropAll(
				workspace,
				settled.nodes,
				nodes.map((node) => settled.at(node.path)),
				settled.at(target.path),
				place,
				(from, to, into) => {
					followMove(workspace, from, to, into);
					followMoves(workspace, from, to);
					opened = opened && movedPath(opened, from, to);
				}
			);
			if (moved) {
				setNewPath(null);
				await load(opened, true);
			}
		} catch {
			toast.error(
				forCount(
					nodes.length,
					"The page could not be moved.",
					"The pages could not be moved."
				)
			);
			await load(opened, true);
		}
	};

	// Blocks dragged from the open page onto another page's row go to the
	// end of that page.
	const moveBlocks = async (target: TreeNode, blocks: DraggedBlocks) => {
		if (!currentPath) {
			return;
		}
		const to = findPath(tree, target.path)?.at(-1) ?? target;
		try {
			const { appendBlocks } = await changes.load();
			const text = await appendBlocks(workspace, currentPath, to, blocks.nodes);
			blocks.remove();
			indexLater(workspace, to.path, text);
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
		const { restorePage } = await changes.load();
		const path = await restorePage(workspace, page.path);
		await load(path);
		setTrashOpen(false);
	};

	const deleteFromTrash = async (page: TreeNode) => {
		const { deleteForever } = await changes.load();
		await deleteForever(workspace, page.path);
		const left = await scanTrash(workspace).then(trashedPages);
		setTrash(left);
		if (left.length === 0) {
			setTrashOpen(false);
		}
	};

	const onTreeChange = useCallback(() => {
		load(currentPath ?? undefined);
	}, [load, currentPath]);

	// The tree picks up the new name; the open page stays open, at its new path
	// if the rename moved it.
	const onRenamed = useCallback(
		async (from: string, to: string) => {
			lastMove.current = { from, to };
			noteRename(workspace.id, from, to);
			followMoves(workspace, from, to);
			loads.current += 1;
			setTree(await scanWorkspace(workspace));
			setExpanded(
				(old) => new Set([...old].map((path) => movedPath(path, from, to)))
			);
			setCurrentPath((old) => old && movedPath(old, from, to));
		},
		[workspace]
	);

	// A link to a PDF, a picture or another file of the workspace.
	const openFile = useCallback(
		async (url: string) => {
			const found = currentPath
				? await findFile(workspace, currentPath, url)
				: null;
			if (found && fileKindOf(found.path)) {
				await open(found.path);
				return;
			}
			toast.error(
				found
					? `Ground does not open ${found.handle.name}.`
					: "That file is not in this workspace."
			);
		},
		[workspace, currentPath, open]
	);

	const openTitle = useCallback(
		(title: string, url?: string) => {
			// A link with a path opens that page; two pages can share a title.
			const path = url && currentPath ? linkedPath(currentPath, url) : null;
			const linked = path ? findPath(tree, path)?.at(-1) : undefined;
			// A subpage of the open page wins over another page with its title.
			const node =
				linked ??
				current?.children.find(
					(child) => child.kind !== "file" && child.title === title
				) ??
				findTitle(tree, title);
			if (node) {
				open(node.path);
			} else if (fileKindOf(title)) {
				// `[[Report.pdf]]` names a file.
				openFile(encodeLocalPath(title)).catch(() => undefined);
			}
		},
		[tree, currentPath, current, open, openFile]
	);

	/** A link clicked in the page: a page, a file or a web address. */
	const openUrl = useCallback(
		(url: string) => {
			if (isNoteLink(url)) {
				openTitle(noteLinkTarget(url).target, url);
			} else if (isExternalUrl(url)) {
				openLink(url);
			} else if (!url.startsWith("#")) {
				openFile(url).catch(() => undefined);
			}
		},
		[openFile, openTitle]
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

	const sidebarTop = (touch: boolean) => (
		<SidebarHeader
			entries={entries}
			entry={entry}
			hidden={sidebarHidden}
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
			onOpenFolder={
				onOpenFolder &&
				(() => {
					setDrawer(false);
					onOpenFolder();
				})
			}
			onSearch={() => {
				setDrawer(false);
				setPalette(true);
			}}
			onSettings={() => {
				setDrawer(false);
				setSettings(true);
			}}
			onSwitchWorkspace={(next) => {
				setDrawer(false);
				onSwitchWorkspace(next);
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
		<div
			className={cn(
				"flex min-h-full flex-col px-2 pb-2",
				touch ? "bg-popover" : "bg-inherit"
			)}
		>
			<SidebarSections
				entries={entries}
				entry={entry}
				onOpenFolder={
					onOpenFolder &&
					(() => {
						setDrawer(false);
						onOpenFolder();
					})
				}
				onRemove={onRemoveWorkspace}
				onSwitch={(next) => {
					setDrawer(false);
					onSwitchWorkspace(next);
				}}
				touch={touch}
			>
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
					workspace={workspace}
				/>
			</SidebarSections>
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
					onPointerLeave={leavePeek}
				>
					{sidebarTop(false)}
					<div className="min-h-0 flex-1 overflow-y-auto bg-inherit">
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
					{/* Desktop window only (index.css): the page blurs under the top bar. */}
					<div aria-hidden="true" data-slot="bar-veil" />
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
							onOpenChange={setAsking}
							open={asking}
						/>
						{current ? (
							<TopBarActions
								dictate={dictation}
								node={current}
								onExport={() => setExporting("page")}
								onTrash={() => {
									if (currentPath) {
										moveToTrash([currentPath]).catch(() => undefined);
									}
								}}
								savedAt={savedAt}
								state={saveState}
								workspace={workspace}
							/>
						) : null}
					</header>
					<main className={scrollClass(file)} data-slot="page-scroll">
						<BlockedNotice entry={blocked} onOpen={onSwitchWorkspace} />
						{file ? (
							<FileView
								key={file.path}
								path={file.path}
								workspace={workspace}
							/>
						) : null}
						{current && currentPath && !file ? (
							<PageArea
								childTitles={childTitles}
								flushRef={flushPage}
								focusTitle={newPath === currentPath}
								idRef={openId}
								key={pageEpoch}
								linkPage={linkPage}
								onIconChange={() => {
									scanWorkspace(workspace).then(setTree, () => undefined);
								}}
								onOpenNew={openNew}
								onOpenPath={open}
								onOpenTitle={openTitle}
								onOpenUrl={openUrl}
								onRenamed={onRenamed}
								onSaved={onSaved}
								onSaveState={onSaveState}
								onTreeChange={onTreeChange}
								path={currentPath}
								workspace={workspace}
							/>
						) : null}
						{current ? null : (
							<FirstRun
								label={workspace.label}
								onImport={() => setImporting(true)}
								onImportNotion={() => setImportingNotion(true)}
								onNewPage={() => newPage(null)}
								onOpenFolder={onOpenFolder}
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
				<PluginSlot
					asking={asking}
					currentPath={currentPath}
					flushPage={flushPage}
					onAskingChange={setAsking}
					onOpenPage={open}
					settings={settings}
					tree={tree}
					workspace={workspace}
				/>
				<CommandPalette
					dictate={current?.kind === "page" && dictation}
					entries={entries}
					entry={entry}
					onAsk={() => setAsking(true)}
					onExport={() => setExporting("workspace")}
					onGuide={openGuide}
					onImport={() => setImporting(true)}
					onImportNotion={() => setImportingNotion(true)}
					onNewPage={(title) => newPage(null, title ?? undefined)}
					onOpen={open}
					onOpenChange={setPalette}
					onOpenFolder={onOpenFolder}
					onOpenSettings={() => setSettings(true)}
					onSwitchWorkspace={onSwitchWorkspace}
					onTrash={trash.length > 0 ? () => setTrashOpen(true) : null}
					open={palette}
					tree={tree}
					workspace={workspace}
				/>
				<SettingsDialog
					entries={entries}
					entry={entry}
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
					onOpenFolder={
						onOpenFolder &&
						(() => {
							setSettings(false);
							onOpenFolder();
						})
					}
					onRemoveWorkspace={onRemoveWorkspace}
					onSwitchWorkspace={(next) => {
						setSettings(false);
						onSwitchWorkspace(next);
					}}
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
						load(first ?? currentPath ?? undefined);
					}}
					onOpenChange={setImporting}
					open={importing}
					workspace={workspace}
				/>
				<NotionImportDialog
					onImported={(first) => {
						load(first ?? currentPath ?? undefined);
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
 * then the page view, Search and New page as icon buttons. Everything else
 * lives in the menu.
 */
function SidebarHeader({
	entries,
	entry,
	hidden,
	onExport,
	onGuide,
	onImport,
	onImportNotion,
	onNewPage,
	onOpenFolder,
	onSearch,
	onSettings,
	onSwitchWorkspace,
	onToggle,
	onTrash,
	touch,
}: {
	entries: WorkspaceEntry[];
	/** The open workspace. */
	entry: WorkspaceEntry;
	hidden: boolean;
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
	onSwitchWorkspace: (entry: WorkspaceEntry) => void;
	onToggle: () => void;
	/** Null while the trash is empty. */
	onTrash: (() => void) | null;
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
					<span className="truncate">{entry.name}</span>
					<ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground/70" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-56">
					{entries.length > 1 ? (
						<DropdownMenuRadioGroup
							aria-label="Workspaces"
							onValueChange={(id) => {
								const next = entries.find((other) => other.id === id);
								if (next) {
									onSwitchWorkspace(next);
								}
							}}
							value={entry.id}
						>
							{entries.map((other) => (
								<DropdownMenuRadioItem
									closeOnClick
									key={other.id}
									value={other.id}
								>
									<WorkspaceIcon entry={other} />
									<WorkspaceName entries={entries} entry={other} />
								</DropdownMenuRadioItem>
							))}
						</DropdownMenuRadioGroup>
					) : null}
					{onOpenFolder ? (
						<DropdownMenuItem onClick={onOpenFolder}>
							<FolderPlusIcon />
							Open a Markdown folder
						</DropdownMenuItem>
					) : null}
					{entries.length > 1 || onOpenFolder ? (
						<DropdownMenuSeparator />
					) : null}
					<DropdownMenuItem onClick={onSettings}>
						<SettingsIcon />
						Settings
						{touch ? null : (
							<DropdownMenuShortcut className="tracking-normal">
								{settingsShortcut()}
							</DropdownMenuShortcut>
						)}
					</DropdownMenuItem>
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
					<DropdownMenuItem onClick={openReport}>
						<BugIcon />
						Report a problem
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
				<PagesViewMenu className={button} />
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

/** Reads the device's time zone each time, so it follows a trip. */
const saveTime = (at: Date): string =>
	at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** A page scrolls where it stands; a file scrolls inside its own view. */
const scrollClass = (file: TreeNode | null): string =>
	cn(
		"min-h-0 flex-1",
		file
			? "flex flex-col overflow-hidden"
			: "overflow-y-auto pb-[env(safe-area-inset-bottom)] md:[scrollbar-gutter:stable_both-edges]"
	);

/** The last workspace, when its folder needs permission again. */
function BlockedNotice({
	entry,
	onOpen,
}: {
	entry: WorkspaceEntry | null;
	onOpen: (entry: WorkspaceEntry) => void;
}) {
	if (!entry) {
		return null;
	}
	return (
		<div
			className="mx-auto flex max-w-[912px] items-center gap-3 px-5 pt-3 text-sm md:px-24"
			data-slot="page-notice"
		>
			<span className="text-muted-foreground">
				{entry.name} needs your permission again.
			</span>
			<button
				className="rounded-full bg-muted px-3 py-1 font-medium hover:bg-accent"
				onClick={() => onOpen(entry)}
				type="button"
			>
				Open {entry.name}
			</button>
		</div>
	);
}

/** The page's own emoji in the breadcrumb, on screens wide enough to show the trail; a file's type. */
function CrumbIcon({ node }: { node: TreeNode }) {
	if (node.kind === "file") {
		return <FileIcon className="size-3.5" path={node.path} />;
	}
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
 * `...` menu; a file only its own menu, a folder only the save dot.
 */
function TopBarActions({
	dictate,
	node,
	onExport,
	onTrash,
	savedAt,
	state,
	workspace,
}: {
	dictate: boolean;
	node: TreeNode;
	onExport: () => void;
	onTrash: () => void;
	savedAt: Date | null;
	state: SaveState;
	workspace: Workspace;
}) {
	if (node.kind === "file") {
		const actions = fileActions(workspace, node.path);
		return actions.length > 0 ? (
			<DropdownMenu>
				<DropdownMenuTrigger aria-label="File actions" className={BAR_BUTTON}>
					<MoreHorizontalIcon className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-max min-w-44">
					{actions.map(({ icon: Icon, label, run }) => (
						<DropdownMenuItem key={label} onClick={run}>
							<Icon />
							{label}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		) : null;
	}
	if (node.kind === "folder") {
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
	const note = useSyncNote();
	const label = [
		state === "saved" && savedAt
			? `${SAVE_LABEL.saved} at ${saveTime(savedAt)}`
			: SAVE_LABEL[state],
		...(note ? [note] : []),
	].join("\n");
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
			? `${SAVE_SHORT.saved} at ${saveTime(savedAt)}`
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
	label,
	onImport,
	onImportNotion,
	onNewPage,
	onOpenFolder,
}: {
	label: string;
	onImport: () => void;
	onImportNotion: () => void;
	onNewPage: () => void;
	onOpenFolder: (() => void) | null;
}) {
	return (
		<div className="flex min-h-full items-center justify-center px-5 py-10">
			<div className="flex w-full max-w-[280px] flex-col gap-3">
				<GroundMark className="ml-2 size-8" />
				<div className="flex flex-col gap-px">
					<FirstRunRow icon={<PlusIcon />} onClick={onNewPage}>
						New page
					</FirstRunRow>
					{onOpenFolder ? (
						<FirstRunRow icon={<FolderPlusIcon />} onClick={onOpenFolder}>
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
