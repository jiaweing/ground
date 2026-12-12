"use client";

import {
	plainLines,
	type SearchDoc,
	searchDocs,
} from "@ground/core/text/search";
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
	FileTextIcon,
	MoonIcon,
	PlusIcon,
	SettingsIcon,
	SunIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { settingsShortcut } from "@/components/settings-dialog";
import { readText, type TreeNode, type Workspace } from "@/lib/workspace";

const RECENT_KEY = "ground:recent";
const RECENT_SHOWN = 8;
const RECENT_KEPT = 20;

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

const recentKey = (workspace: Workspace) =>
	`${RECENT_KEY}:${workspace.local ? workspace.label : ""}`;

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

/**
 * Search and commands (docs/design/app-ui.md, Command palette): recent pages with no query;
 * page titles, page text and actions with one. Enter opens, Ctrl Enter makes a page named
 * after the query.
 */
export function CommandPalette({
	currentPath,
	onNewPage,
	onOpen,
	onOpenChange,
	onOpenSettings,
	open,
	tree,
	workspace,
}: {
	currentPath: string | null;
	onNewPage: (title: string | null) => void;
	onOpen: (path: string) => void;
	onOpenChange: (open: boolean) => void;
	onOpenSettings: () => void;
	open: boolean;
	tree: TreeNode[];
	workspace: Workspace;
}) {
	const { resolvedTheme, setTheme } = useTheme();
	const [query, setQuery] = useState("");
	const [texts, setTexts] = useState<ReadonlyMap<string, string[]>>(new Map());
	const [recent, setRecent] = useState<string[]>([]);
	const pages = useMemo(() => pagesOf(tree), [tree]);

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
		Promise.all(
			pages.map(async (page) => {
				const text = await readText(workspace.root, page.path).catch(() => "");
				return [page.path, plainLines(text)] as const;
			})
		).then((entries) => {
			if (live) {
				setTexts(new Map(entries));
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
	const result = useMemo(() => searchDocs(docs, trimmed), [docs, trimmed]);
	const recentPages = recent
		.map((path) => byPath.get(path))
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
					<CommandGroup heading="Actions">
						<CommandItem
							onSelect={() => run(() => onNewPage(trimmed || null))}
							value="action:new-page"
						>
							<PlusIcon />
							<span className="truncate">
								{trimmed ? `New page “${trimmed}”` : "New page"}
							</span>
							{trimmed ? (
								<CommandShortcut className="hidden md:inline">
									{onMac() ? "⌘ Enter" : "Ctrl Enter"}
								</CommandShortcut>
							) : null}
						</CommandItem>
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
					</CommandGroup>
				</CommandList>
			</Command>
		</CommandDialog>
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
					<PageIcon icon={page.icon} />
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

function PageIcon({ icon }: { icon: string | null }): ReactNode {
	return (
		<span className="flex size-5 shrink-0 items-center justify-center">
			{icon ? (
				<span className="text-base leading-none">{icon}</span>
			) : (
				<FileTextIcon />
			)}
		</span>
	);
}
