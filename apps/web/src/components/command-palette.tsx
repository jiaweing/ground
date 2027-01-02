"use client";

import { fileKindOf } from "@ground/core/files/kinds";
import type { MeaningHit } from "@ground/core/text/chunks";
import {
	plainLines,
	type SearchDoc,
	searchDocs,
} from "@ground/core/text/search";
import { FileIcon } from "@ground/editor/react/file-icon";
import {
	Command,
	CommandDialog,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandShortcut,
} from "@ground/ui/components/command";
import {
	BlocksIcon,
	BookOpenIcon,
	BugIcon,
	DownloadIcon,
	FileArchiveIcon,
	FileTextIcon,
	FolderPlusIcon,
	HistoryIcon,
	MicIcon,
	MoonIcon,
	PlusIcon,
	SettingsIcon,
	SignpostIcon,
	SparklesIcon,
	SunIcon,
	Trash2Icon,
	UploadIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toggleDictation } from "@/components/dictation";
import { PageIconGlyph } from "@/components/page-icon";
import { VIEW_LOOKS } from "@/components/pages-view-menu";
import {
	ClearRow,
	keepFocus,
	ROW_GROUP,
	RowActions,
	UndoLine,
} from "@/components/picker-parts";
import { WorkspaceIcon } from "@/components/workspace-name";
import { useForget, useMemory } from "@/hooks/use-memory";
import { useOpening, usePicker } from "@/hooks/use-picker";
import { chatReady, useChatModel } from "@/lib/chat-model";
import { type Found, TYPO } from "@/lib/find";
import { openDocs } from "@/lib/help";
import { limited } from "@/lib/limit";
import { PAGES_VIEWS, setPagesView, usePagesView } from "@/lib/pages-view";
import { search, topOf } from "@/lib/picker-rules";
import { usePlugins } from "@/lib/plugins/state";
import { memoryOf, OPENED, SEARCHES } from "@/lib/recent";
import { openReport } from "@/lib/report-dialog";
import { searchByMeaning, useSearchModel, warmSearch } from "@/lib/semantic";
import { askShortcut, createShortcut, settingsShortcut } from "@/lib/shortcuts";
import { useVoice } from "@/lib/voice";
import { readText, type TreeNode, type Workspace } from "@/lib/workspace";
import { placeOf, type WorkspaceEntry } from "@/lib/workspaces";

const RECENT_SHOWN = 8;
const SEARCHES_SHOWN = 5;
/** Shortest query that searches by meaning; shorter ones match too loosely. */
const MEANING_MIN = 3;
const MEANING_DELAY = 120;
/** Pages listed for a query, by title. */
const PAGES_SHOWN = 20;
/** Files listed for a query, by name. */
const FILES_SHOWN = 8;
/** Pages read at once for the text search. */
const READS = 32;

interface PageEntry {
	icon: string | null;
	parents: string[];
	path: string;
	title: string;
}

const pagesOf = (nodes: TreeNode[], parents: string[] = []): PageEntry[] =>
	nodes.flatMap((node) => [
		...(node.kind === "page"
			? [{ icon: node.icon, parents, path: node.path, title: node.title }]
			: []),
		...pagesOf(node.children, [...parents, node.title]),
	]);

const filesOf = (nodes: TreeNode[], parents: string[] = []): PageEntry[] =>
	nodes.flatMap((node) =>
		node.kind === "file"
			? [{ icon: null, parents, path: node.path, title: node.title }]
			: filesOf(node.children, [...parents, node.title])
	);

const pathOf = (page: PageEntry): string => page.path;
const wordsOfPage = (page: PageEntry) => ({ name: page.title });
const rowValue = (path: string): string => `page:${path}`;
const searchValue = (id: string): string => `search:${id}`;

/** Of two titles that fit as well, the shorter is the closer one. */
const byTitle = (a: PageEntry, b: PageEntry): number =>
	a.title.length - b.title.length || a.title.localeCompare(b.title);

/** Something the palette runs, in the order it lists them. */
interface Action {
	icon: ReactNode;
	id: string;
	label: string;
	run: () => void;
	shortcut?: string;
}

/** The same wording as the workspace menu in workspace-view.tsx. */
const OPEN_FOLDER = "Open a Markdown folder";

interface PaletteProps {
	/** Offer Dictate: a page is open and the browser can record. */
	dictate: boolean;
	entries: WorkspaceEntry[];
	/** The open workspace. */
	entry: WorkspaceEntry;
	/** Opens Ask AI, offered once a chat model answers. */
	onAsk: () => void;
	onExport: () => void;
	/** Opens the Getting started page, adding it back when it is gone. */
	onGuide: () => void;
	onImport: () => void;
	onImportNotion: () => void;
	onNewPage: (title: string | null) => void;
	onOpen: (path: string) => void;
	onOpenChange: (open: boolean) => void;
	/** Opens a folder as the workspace; null where the browser cannot. */
	onOpenFolder: (() => void) | null;
	onOpenSettings: () => void;
	onSwitchWorkspace: (entry: WorkspaceEntry) => void;
	/** Opens Trash; null while it is empty. */
	onTrash: (() => void) | null;
	open: boolean;
	tree: TreeNode[];
	workspace: Workspace;
}

/**
 * Search and commands (docs/design/app-ui.md, Command palette): recent and
 * pinned pages and files, and recent searches, with no query; page titles,
 * file names, page text, pages close in meaning (once a search model is in
 * use) and actions with one. Enter opens, Ctrl Enter makes a page named after
 * the query.
 */
export function CommandPalette(props: PaletteProps) {
	const { onOpenChange, open, tree, workspace } = props;
	const [texts, setTexts] = useState<ReadonlyMap<string, string[]>>(new Map());
	const { active: model } = useSearchModel();
	const opening = useOpening(open);
	const pages = useMemo(() => pagesOf(tree), [tree]);

	// Read every page when the palette opens, so the text search sees the latest saves.
	useEffect(() => {
		if (!open) {
			return;
		}
		let live = true;
		const limit = limited(READS);
		Promise.all(
			pages.map((page) =>
				limit(async () => {
					const text = live
						? await readText(workspace.root, page.path).catch(() => "")
						: "";
					return [page.path, plainLines(text)] as const;
				})
			)
		).then((read) => {
			if (live) {
				setTexts(new Map(read));
			}
		});
		return () => {
			live = false;
		};
	}, [open, pages, workspace]);

	// Start the search model as the palette opens, so the first query does not wait for it.
	useEffect(() => {
		if (open && model) {
			warmSearch();
		}
	}, [open, model]);

	return (
		<CommandDialog
			description="Search pages and run commands"
			onOpenChange={onOpenChange}
			open={open}
			title="Search"
		>
			<PaletteBody {...props} key={opening} pages={pages} texts={texts} />
		</CommandDialog>
	);
}

/** The search and its rows; each opening has its own, so it starts blank. */
function PaletteBody({
	dictate,
	entries,
	entry,
	onAsk,
	onExport,
	onGuide,
	onImport,
	onImportNotion,
	onNewPage,
	onOpen,
	onOpenChange,
	onOpenFolder,
	onOpenSettings,
	onSwitchWorkspace,
	onTrash,
	pages,
	texts,
	tree,
	workspace,
}: PaletteProps & {
	pages: PageEntry[];
	/** The lines of each page, by path. */
	texts: ReadonlyMap<string, string[]>;
}) {
	const { resolvedTheme, setTheme } = useTheme();
	const [query, setQuery] = useState("");
	const [meaning, setMeaning] = useState<MeaningHit[]>([]);
	const searchRef = useRef<HTMLInputElement | null>(null);
	const { active: model } = useSearchModel();
	const recording = useVoice().recordingSince !== null;
	const askReady = chatReady(useChatModel());
	const pagesView = usePagesView();
	const { actions: pluginActions } = usePlugins();

	const memory = memoryOf(workspace);
	const opened = useMemory(memory, OPENED);
	const searches = useMemory(memory, SEARCHES);
	const { forget, note } = useForget(memory);
	const picker = usePicker(searchRef, note);

	const files = useMemo(() => filesOf(tree), [tree]);
	const docs = useMemo<SearchDoc[]>(
		() =>
			pages.map((page) => ({
				lines: texts.get(page.path) ?? [],
				parents: page.parents,
				path: page.path,
				title: page.title,
			})),
		[pages, texts]
	);
	const byPath = useMemo(
		() => new Map(pages.map((page) => [page.path, page])),
		[pages]
	);
	const trimmed = query.trim();

	// Pages close in meaning, a moment after typing stops.
	useEffect(() => {
		if (!model || trimmed.length < MEANING_MIN) {
			setMeaning([]);
			return;
		}
		let live = true;
		const timer = setTimeout(() => {
			searchByMeaning(workspace, trimmed).then(
				(hits) => live && setMeaning(hits),
				() => live && setMeaning([])
			);
		}, MEANING_DELAY);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [model, trimmed, workspace]);

	const run = (action: () => void) => {
		onOpenChange(false);
		action();
	};
	/** Opens a page or file, and keeps the search that led to it. */
	const openPath = (path: string) => {
		if (trimmed) {
			memory.add(SEARCHES, { id: trimmed.toLowerCase(), text: trimmed });
		}
		run(() => onOpen(path));
	};

	const dark = resolvedTheme === "dark";
	const actions: Action[] = [
		...(askReady
			? [
					{
						icon: <SparklesIcon />,
						id: "ask",
						label: "Ask AI",
						run: onAsk,
						shortcut: askShortcut(),
					},
				]
			: []),
		{
			icon: dark ? <SunIcon /> : <MoonIcon />,
			id: "theme",
			label: dark ? "Switch to light theme" : "Switch to dark theme",
			run: () => setTheme(dark ? "light" : "dark"),
		},
		{
			icon: <SettingsIcon />,
			id: "settings",
			label: "Open settings",
			run: onOpenSettings,
			shortcut: settingsShortcut(),
		},
		...(dictate
			? [
					{
						icon: <MicIcon />,
						id: "dictate",
						label: recording ? "Stop dictation" : "Dictate",
						run: () => toggleDictation(recording),
					},
				]
			: []),
		...entries
			.filter(({ id }) => id !== entry.id)
			.map((other) => {
				const place = placeOf(other, entries);
				return {
					icon: <WorkspaceIcon entry={other} />,
					id: `switch:${other.id}`,
					label: `Switch to ${other.name}${place ? ` (${place})` : ""}`,
					run: () => onSwitchWorkspace(other),
				};
			}),
		...(onOpenFolder
			? [
					{
						icon: <FolderPlusIcon />,
						id: "open-folder",
						label: OPEN_FOLDER,
						run: onOpenFolder,
					},
				]
			: []),
		...PAGES_VIEWS.filter((choice) => choice !== pagesView).map((choice) => {
			const Icon = VIEW_LOOKS[choice].icon;
			return {
				icon: <Icon />,
				id: `view:${choice}`,
				label: `Show pages as a ${choice}`,
				run: () => setPagesView(choice),
			};
		}),
		...pluginActions.map(({ key, label, run: start }) => ({
			icon: <BlocksIcon />,
			id: `plugin:${key}`,
			label,
			run: start,
		})),
		{
			icon: <UploadIcon />,
			id: "import",
			label: "Import Markdown",
			run: onImport,
		},
		{
			icon: <FileArchiveIcon />,
			id: "import-notion",
			label: "Import from Notion",
			run: onImportNotion,
		},
		{
			icon: <DownloadIcon />,
			id: "export",
			label: "Export workspace",
			run: onExport,
		},
		...(onTrash
			? [{ icon: <Trash2Icon />, id: "trash", label: "Trash", run: onTrash }]
			: []),
		{
			icon: <SignpostIcon />,
			id: "guide",
			label: "Getting started",
			run: onGuide,
		},
		{
			icon: <BookOpenIcon />,
			id: "help",
			label: "Help and docs",
			run: openDocs,
		},
		{
			icon: <BugIcon />,
			id: "report",
			label: "Report a problem",
			run: openReport,
		},
	];

	const { recent: lately } = opened;
	const pagesFound = useMemo(
		() =>
			search(
				{ all: pages, idOf: pathOf, recent: lately },
				trimmed,
				wordsOfPage,
				byTitle
			),
		[pages, lately, trimmed]
	);
	const filesFound = useMemo(
		() =>
			search(
				{ all: files, idOf: pathOf, recent: lately },
				trimmed,
				wordsOfPage
			),
		[files, lately, trimmed]
	);
	const actionsFound = search(
		{ all: actions, idOf: ({ id }) => id },
		trimmed,
		({ label }) => ({ name: label })
	);
	const inText = useMemo(
		() => searchDocs(docs, trimmed).content,
		[docs, trimmed]
	);
	// What only looks like the text is listed when nothing really fits it.
	const isExact =
		inText.length > 0 ||
		[pagesFound, filesFound, actionsFound].some((found) =>
			found.some(({ at }) => at < TYPO)
		);
	const hitsOf = <T,>(found: Found<T>[]): T[] =>
		found.filter(({ at }) => !isExact || at < TYPO).map(({ one }) => one);
	const pageHits = hitsOf(pagesFound).slice(0, PAGES_SHOWN);
	const fileHits = hitsOf(filesFound).slice(0, FILES_SHOWN);
	const actionHits = trimmed ? hitsOf(actionsFound) : actions;
	// A typed action name runs that action on Enter: New page then goes last
	// and keeps its own shortcut.
	const isActionNamed = actionsFound.some(({ at }) => at < TYPO);

	const shown = new Set(pageHits.map(pathOf));
	const textHits = inText.filter(({ path }) => !shown.has(path));
	const inTextToo = new Set(textHits.map(({ path }) => path));
	const meaningHits = meaning.filter(
		({ path }) => byPath.has(path) && !(shown.has(path) || inTextToo.has(path))
	);

	const top = topOf(
		{
			all: [...pages, ...files],
			idOf: pathOf,
			pinned: opened.pinned,
			recent: lately,
		},
		RECENT_SHOWN
	);
	const pins = new Set(opened.pinned);
	const recentSearches = searches.rows
		.slice(0, SEARCHES_SHOWN)
		.map(({ id, text = id }) => ({ id, text }));
	const forgettable = [
		...top.recent.map(({ path, title }) => ({
			forget: () => forget(OPENED, `Removed “${title}”`, path),
			value: rowValue(path),
		})),
		...recentSearches.map(({ id, text }) => ({
			forget: () => forget(SEARCHES, `Removed “${text}”`, id),
			value: searchValue(id),
		})),
	];

	/** What every list of pages needs to open and pin its rows. */
	const rows = {
		isPinned: (path: string) => pins.has(path),
		onOpen: openPath,
		onPin: (path: string) =>
			picker.change(() => memory.pin(OPENED, { id: path }), rowValue(path)),
		selected: picker.selected,
	};
	const newPage = (
		<NewPageAction onNewPage={onNewPage} query={trimmed} run={run} />
	);

	return (
		<Command
			loop
			onKeyDown={(event) => {
				if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
					event.preventDefault();
					run(() => onNewPage(trimmed || null));
					return;
				}
				picker.onKeyDown(event, query === "" ? forgettable : null);
			}}
			onValueChange={picker.setSelected}
			shouldFilter={false}
			value={picker.selected}
		>
			<CommandInput
				onValueChange={setQuery}
				placeholder="Search pages or type a command"
				ref={searchRef}
				value={query}
			/>
			<CommandList>
				{trimmed ? null : (
					<>
						<PageGroup
							{...rows}
							heading="Recent"
							onRemove={(path) => picker.remove(forgettable, rowValue(path))}
							pages={top.recent}
						>
							<ClearRow
								label="Clear recent pages"
								onClear={() =>
									picker.change(() => forget(OPENED, "Cleared recent pages"))
								}
								value="clear:pages"
							/>
						</PageGroup>
						<PageGroup {...rows} heading="Pinned" pages={top.pinned} />
						{recentSearches.length > 0 ? (
							<CommandGroup heading="Recent searches">
								{recentSearches.map(({ id, text }) => (
									<CommandItem
										aria-label={text}
										className={ROW_GROUP}
										key={id}
										onMouseDown={keepFocus}
										onSelect={() => setQuery(text)}
										value={searchValue(id)}
									>
										<span className="flex size-5 shrink-0 items-center justify-center">
											<HistoryIcon />
										</span>
										<span className="truncate">{text}</span>
										<RowActions
											isSelected={picker.selected === searchValue(id)}
											name={text}
											onRemove={() =>
												picker.remove(forgettable, searchValue(id))
											}
										/>
									</CommandItem>
								))}
								<ClearRow
									label="Clear recent searches"
									onClear={() =>
										picker.change(() =>
											forget(SEARCHES, "Cleared recent searches")
										)
									}
									value="clear:searches"
								/>
							</CommandGroup>
						) : null}
					</>
				)}
				<PageGroup {...rows} heading="Pages" pages={pageHits} />
				<PageGroup {...rows} heading="Files" pages={fileHits} />
				{textHits.length > 0 ? (
					<CommandGroup heading="Content">
						{textHits.map((hit) => (
							<CommandItem
								key={hit.path}
								onSelect={() => openPath(hit.path)}
								value={`content:${hit.path}`}
							>
								<PageIcon icon={byPath.get(hit.path)?.icon ?? null} />
								<span className="max-w-[40%] shrink-0 truncate">
									{hit.title}
								</span>
								<span className="min-w-0 truncate text-[13px] text-muted-foreground">
									{hit.before}
									<mark className="rounded-sm bg-page-yellow-bg px-0.5 text-foreground">
										{hit.match}
									</mark>
									{hit.after}
								</span>
							</CommandItem>
						))}
					</CommandGroup>
				) : null}
				{meaningHits.length > 0 ? (
					<CommandGroup heading="By meaning">
						{meaningHits.map((hit) => (
							<CommandItem
								key={hit.path}
								onSelect={() => openPath(hit.path)}
								value={`meaning:${hit.path}`}
							>
								<PageIcon icon={byPath.get(hit.path)?.icon ?? null} />
								<span className="max-w-[40%] shrink-0 truncate">
									{byPath.get(hit.path)?.title}
								</span>
								<span className="min-w-0 truncate text-[13px] text-muted-foreground">
									{hit.text.replaceAll("\n", " ")}
								</span>
							</CommandItem>
						))}
					</CommandGroup>
				) : null}
				<CommandGroup heading="Actions">
					{!isActionNamed && newPage}
					{actionHits.map((action) => (
						<CommandItem
							key={action.id}
							onSelect={() => run(action.run)}
							value={`action:${action.id}`}
						>
							{action.icon}
							<span className="truncate">{action.label}</span>
							{action.shortcut ? (
								<CommandShortcut className="hidden md:inline">
									{action.shortcut}
								</CommandShortcut>
							) : null}
						</CommandItem>
					))}
					{isActionNamed && newPage}
				</CommandGroup>
			</CommandList>
			<UndoLine note={note} onUndo={picker.undo} />
		</Command>
	);
}

/** New page, named after the typed text when there is some. */
function NewPageAction({
	onNewPage,
	query,
	run,
}: {
	onNewPage: (title: string | null) => void;
	query: string;
	run: (action: () => void) => void;
}) {
	return (
		<CommandItem
			onSelect={() => run(() => onNewPage(query || null))}
			value="action:new-page"
		>
			<PlusIcon />
			<span className="truncate">
				{query ? `New page “${query}”` : "New page"}
			</span>
			{query ? (
				<CommandShortcut className="hidden md:inline">
					{createShortcut()}
				</CommandShortcut>
			) : null}
		</CommandItem>
	);
}

function PageGroup({
	children,
	heading,
	isPinned,
	onOpen,
	onPin,
	onRemove,
	pages,
	selected,
}: {
	/** Goes under the pages. */
	children?: ReactNode;
	heading: string;
	isPinned: (path: string) => boolean;
	onOpen: (path: string) => void;
	onPin: (path: string) => void;
	/** Takes a page out of recent, in the group that lists those. */
	onRemove?: (path: string) => void;
	pages: PageEntry[];
	/** The value of the selected row. */
	selected: string;
}) {
	if (pages.length === 0) {
		return null;
	}
	return (
		<CommandGroup heading={heading}>
			{pages.map(({ icon, parents, path, title }) => (
				<CommandItem
					aria-label={[title, ...parents].join(", ")}
					className={ROW_GROUP}
					key={path}
					onSelect={() => onOpen(path)}
					value={rowValue(path)}
				>
					<PageIcon icon={icon} path={path} />
					<span className="truncate">{title}</span>
					{parents.length > 0 ? (
						<span className="min-w-0 truncate text-muted-foreground text-xs">
							{parents.join(" / ")}
						</span>
					) : null}
					<RowActions
						isPinned={isPinned(path)}
						isSelected={selected === rowValue(path)}
						name={title}
						onPin={() => onPin(path)}
						onRemove={onRemove ? () => onRemove(path) : undefined}
					/>
				</CommandItem>
			))}
			{children}
		</CommandGroup>
	);
}

/** A page's icon; a file's type, by its `path`. */
function PageIcon({
	icon,
	path,
}: {
	icon: string | null;
	path?: string;
}): ReactNode {
	if (path && fileKindOf(path)) {
		return (
			<span className="flex size-5 shrink-0 items-center justify-center">
				<FileIcon path={path} />
			</span>
		);
	}
	return (
		<span className="flex size-5 shrink-0 items-center justify-center">
			{icon ? (
				<PageIconGlyph className="size-5 text-base" icon={icon} />
			) : (
				<FileTextIcon />
			)}
		</span>
	);
}
