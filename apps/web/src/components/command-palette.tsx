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
	BookOpenIcon,
	DownloadIcon,
	FileArchiveIcon,
	FileTextIcon,
	FolderPlusIcon,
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
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { toggleDictation } from "@/components/dictation";
import { PageIconGlyph } from "@/components/page-icon";
import { settingsShortcut } from "@/components/settings-dialog";
import { WorkspaceIcon } from "@/components/workspace-name";
import { chatReady, useChatModel } from "@/lib/chat-model";
import { openDocs } from "@/lib/help";
import { limited } from "@/lib/limit";
import { searchByMeaning, useSearchModel, warmSearch } from "@/lib/semantic";
import { useVoice } from "@/lib/voice";
import { readText, type TreeNode, type Workspace } from "@/lib/workspace";
import { placeOf, type WorkspaceEntry } from "@/lib/workspaces";

const RECENT_KEY = "ground:recent";
const RECENT_SHOWN = 8;
const RECENT_KEPT = 20;
/** Shortest query that searches by meaning; shorter ones match too loosely. */
const MEANING_MIN = 3;
const MEANING_DELAY = 120;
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

const SPACES = /\s+/;

/** The files whose name has every word of `query`; a name that starts with it first. */
const filesNamed = (files: PageEntry[], query: string): PageEntry[] => {
	const needle = query.toLowerCase();
	const words = needle.split(SPACES).filter(Boolean);
	const found = files.filter(({ title }) => {
		const name = title.toLowerCase();
		return words.every((word) => name.includes(word));
	});
	const starts = (file: PageEntry) =>
		file.title.toLowerCase().startsWith(needle) ? 0 : 1;
	return found.sort((a, b) => starts(a) - starts(b)).slice(0, FILES_SHOWN);
};

const recentKey = (workspace: Workspace) => `${RECENT_KEY}:${workspace.id}`;

const readRecent = (workspace: Workspace): string[] => {
	try {
		const list: unknown = JSON.parse(
			localStorage.getItem(recentKey(workspace)) ?? "[]"
		);
		return Array.isArray(list)
			? list.filter((item) => typeof item === "string")
			: [];
	} catch {
		return [];
	}
};

const onMac = (): boolean =>
	typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** `Ctrl K`, or `⌘K` on a Mac. */
export const paletteShortcut = (): string => (onMac() ? "⌘K" : "Ctrl K");

/** `Ctrl J`, or `⌘J` on a Mac: Ask AI. */
export const askShortcut = (): string => (onMac() ? "⌘J" : "Ctrl J");

/**
 * Search and commands (docs/design/app-ui.md, Command palette): recent pages and files with no
 * query; page titles, file names, page text, pages close in meaning (once a search model is in use) and
 * actions with one. Enter opens, Ctrl Enter makes a page named after the query.
 */
export function CommandPalette({
	currentPath,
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
	open,
	tree,
	workspace,
}: {
	currentPath: string | null;
	/** Opens Ask AI, offered once a chat model answers. */
	onAsk: () => void;
	/** Offer Dictate: a page is open and the browser can record. */
	dictate: boolean;
	entries: WorkspaceEntry[];
	/** The open workspace. */
	entry: WorkspaceEntry;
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
}) {
	const { resolvedTheme, setTheme } = useTheme();
	const [query, setQuery] = useState("");
	const [texts, setTexts] = useState<ReadonlyMap<string, string[]>>(new Map());
	const [recent, setRecent] = useState<string[]>([]);
	const [meaning, setMeaning] = useState<MeaningHit[]>([]);
	const { active: model } = useSearchModel();
	const recording = useVoice().recordingSince !== null;
	const askReady = chatReady(useChatModel());
	const pages = useMemo(() => pagesOf(tree), [tree]);
	const files = useMemo(() => filesOf(tree), [tree]);

	// Ctrl K (Cmd K) from anywhere, before the editor sees it.
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				(event.ctrlKey || event.metaKey) &&
				!event.altKey &&
				event.key.toLowerCase() === "k"
			) {
				event.preventDefault();
				event.stopPropagation();
				onOpenChange(!open);
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [open, onOpenChange]);

	// Remember the pages opened, newest first.
	useEffect(() => {
		if (!currentPath) {
			return;
		}
		const next = [
			currentPath,
			...readRecent(workspace).filter((path) => path !== currentPath),
		].slice(0, RECENT_KEPT);
		localStorage.setItem(recentKey(workspace), JSON.stringify(next));
	}, [workspace, currentPath]);

	// Read every page when the palette opens, so the text search sees the latest saves.
	useEffect(() => {
		if (!open) {
			setQuery("");
			return;
		}
		setRecent(readRecent(workspace));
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
	const fileHits = useMemo(
		() => (trimmed ? filesNamed(files, trimmed) : []),
		[files, trimmed]
	);
	const result = useMemo(() => searchDocs(docs, trimmed), [docs, trimmed]);

	// Start the search model as the palette opens, so the first query does not wait for it.
	useEffect(() => {
		if (open && model) {
			warmSearch();
		}
	}, [open, model]);

	// Pages close in meaning, a moment after typing stops.
	useEffect(() => {
		if (!(open && model) || trimmed.length < MEANING_MIN) {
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
	}, [open, model, trimmed, workspace]);

	const shown = new Set([
		...result.pages.map((hit) => hit.path),
		...result.content.map((hit) => hit.path),
	]);
	const meaningHits = meaning.filter(
		(hit) => byPath.has(hit.path) && !shown.has(hit.path)
	);
	const recentPages = recent
		.map((path) => byPath.get(path) ?? files.find((file) => file.path === path))
		.filter((page): page is PageEntry => page !== undefined)
		.slice(0, RECENT_SHOWN);

	const run = (action: () => void) => {
		onOpenChange(false);
		action();
	};
	const dark = resolvedTheme === "dark";
	const themeLabel = dark ? "Switch to light theme" : "Switch to dark theme";
	const offered = (label: string) =>
		!trimmed || label.toLowerCase().includes(trimmed.toLowerCase());
	const showTheme = offered(themeLabel);
	const showSettings = offered("Open settings");
	const showExport = offered("Export workspace");
	const showImport = offered("Import Markdown");
	const showImportNotion = offered("Import from Notion");
	const dictateLabel = recording ? "Stop dictation" : "Dictate";
	const showDictate = dictate && offered(dictateLabel);
	const showAsk = askReady && offered("Ask AI");
	const showHelp = offered("Help and docs");
	const showGuide = offered("Getting started");

	const switches = entries
		.filter(({ id }) => id !== entry.id)
		.map((other) => {
			const place = placeOf(other, entries);
			return {
				label: `Switch to ${other.name}${place ? ` (${place})` : ""}`,
				other,
			};
		});

	// A typed action name runs that action on Enter: New page then goes last
	// and keeps its own shortcut.
	const actionNamed = namesAction(trimmed, [
		["Ask AI", askReady],
		[themeLabel, true],
		["Open settings", true],
		[dictateLabel, dictate],
		...switches.map(({ label }): [string, boolean] => [label, true]),
		[OPEN_FOLDER, onOpenFolder],
		["Import Markdown", true],
		["Import from Notion", true],
		["Export workspace", true],
		["Trash", onTrash],
		["Getting started", true],
		["Help and docs", true],
	]);

	return (
		<CommandDialog
			description="Search pages and run commands"
			onOpenChange={onOpenChange}
			open={open}
			title="Search"
		>
			<Command
				loop
				onKeyDown={(event) => {
					if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
						event.preventDefault();
						run(() => onNewPage(trimmed || null));
					}
				}}
				shouldFilter={false}
			>
				<CommandInput
					onValueChange={setQuery}
					placeholder="Search pages or type a command"
					value={query}
				/>
				<CommandList>
					{trimmed ? null : (
						<PageGroup
							heading="Recent"
							onOpen={(path) => run(() => onOpen(path))}
							pages={recentPages}
						/>
					)}
					{trimmed ? (
						<PageGroup
							heading="Pages"
							onOpen={(path) => run(() => onOpen(path))}
							pages={result.pages.map((hit) => ({
								icon: byPath.get(hit.path)?.icon ?? null,
								parents: [...hit.parents],
								path: hit.path,
								title: hit.title,
							}))}
						/>
					) : null}
					<PageGroup
						heading="Files"
						onOpen={(path) => run(() => onOpen(path))}
						pages={fileHits}
					/>
					{result.content.length > 0 ? (
						<CommandGroup heading="Content">
							{result.content.map((hit) => (
								<CommandItem
									key={hit.path}
									onSelect={() => run(() => onOpen(hit.path))}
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
									onSelect={() => run(() => onOpen(hit.path))}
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
						<NewPageAction
							onNewPage={onNewPage}
							query={trimmed}
							run={run}
							shown={!actionNamed}
						/>
						{showAsk ? (
							<CommandItem onSelect={() => run(onAsk)} value="action:ask">
								<SparklesIcon />
								Ask AI
								<CommandShortcut className="hidden md:inline">
									{askShortcut()}
								</CommandShortcut>
							</CommandItem>
						) : null}
						{showTheme ? (
							<CommandItem
								onSelect={() => run(() => setTheme(dark ? "light" : "dark"))}
								value="action:theme"
							>
								{dark ? <SunIcon /> : <MoonIcon />}
								{themeLabel}
							</CommandItem>
						) : null}
						{showSettings ? (
							<CommandItem
								onSelect={() => run(onOpenSettings)}
								value="action:settings"
							>
								<SettingsIcon />
								Open settings
								<CommandShortcut className="hidden md:inline">
									{settingsShortcut()}
								</CommandShortcut>
							</CommandItem>
						) : null}
						{showDictate ? (
							<CommandItem
								onSelect={() => run(() => toggleDictation(recording))}
								value="action:dictate"
							>
								<MicIcon />
								{dictateLabel}
							</CommandItem>
						) : null}
						{switches.map(({ label, other }) => (
							<WorkspaceAction
								action={() => onSwitchWorkspace(other)}
								icon={<WorkspaceIcon entry={other} />}
								key={other.id}
								label={label}
								query={trimmed}
								run={run}
								value={`action:switch:${other.id}`}
							/>
						))}
						<WorkspaceAction
							action={onOpenFolder}
							icon={<FolderPlusIcon />}
							label={OPEN_FOLDER}
							query={trimmed}
							run={run}
							value="action:open-folder"
						/>
						{showImport ? (
							<CommandItem onSelect={() => run(onImport)} value="action:import">
								<UploadIcon />
								Import Markdown
							</CommandItem>
						) : null}
						{showImportNotion ? (
							<CommandItem
								onSelect={() => run(onImportNotion)}
								value="action:import-notion"
							>
								<FileArchiveIcon />
								Import from Notion
							</CommandItem>
						) : null}
						{showExport ? (
							<CommandItem onSelect={() => run(onExport)} value="action:export">
								<DownloadIcon />
								Export workspace
							</CommandItem>
						) : null}
						<WorkspaceAction
							action={onTrash}
							icon={<Trash2Icon />}
							label="Trash"
							query={trimmed}
							run={run}
							value="action:trash"
						/>
						{showGuide ? (
							<CommandItem onSelect={() => run(onGuide)} value="action:guide">
								<SignpostIcon />
								Getting started
							</CommandItem>
						) : null}
						{showHelp ? (
							<CommandItem onSelect={() => run(openDocs)} value="action:help">
								<BookOpenIcon />
								Help and docs
							</CommandItem>
						) : null}
						<NewPageAction
							onNewPage={onNewPage}
							query={trimmed}
							run={run}
							shown={actionNamed}
						/>
					</CommandGroup>
				</CommandList>
			</Command>
		</CommandDialog>
	);
}

/** True when the typed text names an action the palette can run right now. */
function namesAction(
	query: string,
	actions: [label: string, ready: unknown][]
): boolean {
	const needle = query.toLowerCase();
	return (
		needle !== "" &&
		actions.some(
			([label, ready]) => Boolean(ready) && label.toLowerCase().includes(needle)
		)
	);
}

/** New page, named after the typed text when there is some. */
function NewPageAction({
	onNewPage,
	query,
	run,
	shown,
}: {
	onNewPage: (title: string | null) => void;
	query: string;
	run: (action: () => void) => void;
	shown: boolean;
}) {
	if (!shown) {
		return null;
	}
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
					{onMac() ? "⌘ Enter" : "Ctrl Enter"}
				</CommandShortcut>
			) : null}
		</CommandItem>
	);
}

/** The same wording as the workspace menu in workspace-view.tsx. */
const OPEN_FOLDER = "Open a Markdown folder";

/**
 * A workspace menu action in the palette. It shows when there is something
 * to run (`action` is null when the menu hides the row too) and the label
 * matches what was typed.
 */
function WorkspaceAction({
	action,
	icon,
	label,
	query,
	run,
	value,
}: {
	action: (() => void) | null;
	icon: ReactNode;
	label: string;
	query: string;
	run: (action: () => void) => void;
	value: string;
}) {
	if (!(action && label.toLowerCase().includes(query.toLowerCase()))) {
		return null;
	}
	return (
		<CommandItem onSelect={() => run(action)} value={value}>
			{icon}
			<span className="truncate">{label}</span>
		</CommandItem>
	);
}

function PageGroup({
	heading,
	onOpen,
	pages,
}: {
	heading: string;
	onOpen: (path: string) => void;
	pages: PageEntry[];
}) {
	if (pages.length === 0) {
		return null;
	}
	return (
		<CommandGroup heading={heading}>
			{pages.map((page) => (
				<CommandItem
					key={page.path}
					onSelect={() => onOpen(page.path)}
					value={`${heading}:${page.path}`}
				>
					<PageIcon icon={page.icon} path={page.path} />
					<span className="truncate">{page.title}</span>
					{page.parents.length > 0 ? (
						<span className="min-w-0 truncate text-muted-foreground text-xs">
							{page.parents.join(" / ")}
						</span>
					) : null}
				</CommandItem>
			))}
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
