"use client";

import {
	Activity,
	startTransition,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { loadParts, pageView, semantic } from "@/components/app-parts";
import { OpeningWorkspace } from "@/components/opening-workspace";
import { WorkspaceView } from "@/components/workspace-view";
import { entryInUrl, pageInUrl, workspaceInUrl } from "@/lib/address";
import { afterStart, pageShown } from "@/lib/after-start";
import { useUpdateWatch } from "@/lib/computer-parts";
import type { ScanOptions } from "@/lib/desktop-folder";
import { openPages, type Pages } from "@/lib/open-pages";
import { useSidebarLayout } from "@/lib/sidebar-layout";
import type { Workspace } from "@/lib/workspace";
import {
	canOpenFolder,
	forgetWorkspace,
	listWorkspaces,
	OWN_PAGES,
	openWorkspace,
	pickWorkspace,
	rememberWorkspace,
	type WorkspaceEntry,
} from "@/lib/workspaces";

// Fetched as soon as this file runs, next to the first render and the folder
// being read, so none waits for the others.
if (typeof window !== "undefined") {
	pageView.load().catch(() => undefined);
}

/** A workspace that opens faster than this shows no opening screen, which would only flash. */
const SLOW_MS = 150;
/** How often the number of pages found is shown again. */
const COUNT_MS = 100;

interface Opened {
	/** How it goes in the browser's history. */
	arrive: "push" | "replace";
	entry: WorkspaceEntry;
	/** Counts up, so opening a workspace again starts its view afresh. */
	key: number;
	pages: Pages;
	/** Opened because the workspace asked for could not be, so it is not the one in the address. */
	standIn: boolean;
	workspace: Workspace;
}

interface Opening {
	count: number;
	entry: WorkspaceEntry;
	slow: boolean;
}

interface OpenOptions {
	/** The folder was not on the list before, so it goes off it when it does not open. */
	added?: boolean;
	arrive: "push" | "replace";
	/** Ask the user for permission to the folder; only works from a click. */
	ask: boolean;
	standIn?: boolean;
	urlPage?: string | null;
}

const atOnce = (update: () => void): void => update();

const isNamed = (error: unknown, name: string): boolean =>
	error instanceof DOMException && error.name === name;

/** Fails once the signal says stop, so a slow read does not hold the window. */
const orStop = <T,>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
	Promise.race([
		work,
		new Promise<never>((_, reject) => {
			signal.addEventListener("abort", () => reject(signal.reason), {
				once: true,
			});
		}),
	]);

/** Reads a workspace's pages, with the open page saved before and after. */
const readWorkspace = async (
	entry: WorkspaceEntry,
	{ ask, urlPage }: Pick<OpenOptions, "ask" | "urlPage">,
	{ onCount, signal }: Required<ScanOptions>,
	save: () => Promise<void> | undefined
): Promise<{ pages: Pages; workspace: Workspace }> => {
	const workspace = await orStop(openWorkspace(entry, ask), signal);
	await save();
	signal.throwIfAborted();
	const pages = await orStop(
		openPages(workspace, urlPage, { onCount, signal }),
		signal
	);
	// Written while the folder was being read.
	await save();
	signal.throwIfAborted();
	return { pages, workspace };
};

/**
 * The app: the workspaces, one of them open (docs/design/app-ui.md,
 * Workspaces). The open one stays as it was until the next is read, so
 * Cancel goes straight back to it.
 */
export function GroundApp() {
	const [entries, setEntries] = useState<WorkspaceEntry[]>([]);
	const [opened, setOpened] = useState<Opened | null>(null);
	const [opening, setOpening] = useState<Opening | null>(null);
	/** A folder the browser wants permission for again. */
	const [blocked, setBlocked] = useState<WorkspaceEntry | null>(null);
	const [folderSupport, setFolderSupport] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	/** Counts the times another workspace did not open, so the address is put right. */
	const [stayed, setStayed] = useState(0);
	const flushPage = useRef<(() => Promise<void>) | null>(null);
	useUpdateWatch(flushPage);
	const layout = useSidebarLayout();
	/** The opening in progress; a later one takes its place. */
	const run = useRef<{ id: string; stop: AbortController } | null>(null);
	const openedRef = useRef<Opened | null>(null);

	const forget = useCallback(async (entry: WorkspaceEntry) => {
		await forgetWorkspace(entry.id);
		setEntries((old) => old.filter(({ id }) => id !== entry.id));
		setBlocked((old) => (old?.id === entry.id ? null : old));
	}, []);

	/** After a folder did not open; `error` is null when the user stopped it. */
	const notOpened = useCallback(
		async (
			entry: WorkspaceEntry,
			{ added, ask }: Pick<OpenOptions, "added" | "ask">,
			error: unknown
		) => {
			if (added) {
				await forget(entry).catch(() => undefined);
			}
			if (error !== null) {
				sayWhy(error, entry, {
					onBlocked: ask ? null : () => setBlocked(entry),
					onRemove: added ? null : () => forget(entry),
				});
			}
		},
		[forget]
	);

	/** Reads a workspace and shows it. Says whether it is open now. */
	const open = useCallback(
		async (
			entry: WorkspaceEntry,
			{ added, arrive, ask, standIn = false, urlPage }: OpenOptions
		): Promise<boolean> => {
			run.current?.stop.abort();
			const stop = new AbortController();
			const { signal } = stop;
			const mine = { id: entry.id, stop };
			run.current = mine;
			// The first workspace is built in short steps, so a slow phone still
			// answers. It takes the place of the opening screen in the same step.
			const show = openedRef.current ? atOnce : startTransition;
			setOpening({ count: 0, entry, slow: false });
			const change = (next: Partial<Opening>) => {
				if (run.current === mine) {
					setOpening((old) => old && { ...old, ...next });
				}
			};
			const slow = setTimeout(() => change({ slow: true }), SLOW_MS);
			let counted = 0;
			const onCount = (count: number) => {
				if (performance.now() - counted > COUNT_MS) {
					counted = performance.now();
					change({ count });
				}
			};
			try {
				const read = await readWorkspace(
					entry,
					{ ask, urlPage },
					{ onCount, signal },
					() => flushPage.current?.()
				);
				const next: Opened = {
					...read,
					arrive,
					entry,
					key: (openedRef.current?.key ?? 0) + 1,
					standIn,
				};
				openedRef.current = next;
				show(() => setOpened(next));
				if (!standIn) {
					setBlocked(null);
					rememberWorkspace(entry.id).catch(() => undefined);
				}
				return true;
			} catch (error) {
				if (run.current !== mine) {
					return false;
				}
				run.current = null;
				setStayed((count) => count + 1);
				await notOpened(entry, { added, ask }, signal.aborted ? null : error);
				return false;
			} finally {
				clearTimeout(slow);
				if (run.current === mine) {
					run.current = null;
				}
				if (run.current === null) {
					show(() => setOpening(null));
				}
			}
		},
		[notOpened]
	);

	// At the start: the workspace in the address after a reload, else the one
	// open last. One that cannot open leaves Ground's own pages.
	const start = useCallback(async () => {
		const { current, entries: found } = await listWorkspaces();
		setEntries(found);
		const asked = workspaceInUrl() ?? current;
		const known = found.find(({ id }) => id === asked);
		const entry =
			known ?? found.find(({ id }) => id === current) ?? found[0] ?? OWN_PAGES;
		const ready = await open(entry, {
			arrive: "replace",
			ask: false,
			urlPage: known ? pageInUrl() : null,
		});
		if (ready || openedRef.current || run.current) {
			return;
		}
		const own =
			entry.id !== OWN_PAGES.id &&
			found.includes(OWN_PAGES) &&
			(await open(OWN_PAGES, { arrive: "replace", ask: false, standIn: true }));
		if (!(own || openedRef.current || run.current)) {
			setProblem("This browser does not let Ground keep files.");
		}
	}, [open]);

	useEffect(() => {
		setFolderSupport(canOpenFolder());
		afterStart(() => {
			semantic
				.load()
				.then(({ startSearchModel }) => startSearchModel())
				.catch(() => undefined);
			loadParts().catch(() => undefined);
		});
		start().catch(() =>
			setProblem("This browser does not let Ground keep files.")
		);
	}, [start]);

	useEffect(() => {
		if (problem) {
			pageShown();
		}
	}, [problem]);

	// Back and Forward to a page in another workspace open that workspace.
	useEffect(() => {
		const onPopState = () => {
			const entry = entryInUrl(entries);
			const here = run.current?.id ?? openedRef.current?.entry.id;
			if (entry && entry.id !== here) {
				open(entry, { arrive: "replace", ask: false, urlPage: pageInUrl() });
			}
		};
		window.addEventListener("popstate", onPopState);
		return () => window.removeEventListener("popstate", onPopState);
	}, [entries, open]);

	const switchTo = (entry: WorkspaceEntry, added = false) => {
		if (entry.id === openedRef.current?.entry.id && !run.current) {
			return;
		}
		open(entry, { added, arrive: "push", ask: true });
	};

	const openFolder = async () => {
		try {
			const picked = await pickWorkspace();
			if (!picked) {
				return;
			}
			const { added, entry } = picked;
			setEntries((old) =>
				old.some(({ id }) => id === entry.id) ? old : [...old, entry]
			);
			switchTo(entry, added);
		} catch {
			toast.error("The folder could not be opened.");
		}
	};

	const remove = async (entry: WorkspaceEntry) => {
		const isOpen = openedRef.current?.entry.id === entry.id;
		if (isOpen && !(await open(OWN_PAGES, { arrive: "push", ask: false }))) {
			return;
		}
		try {
			await forget(entry);
			toast(`${entry.name} is off the list. Its files stay in the folder.`);
		} catch {
			toast.error(`${entry.name} could not be taken off the list.`);
		}
	};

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
	const slow = opening?.slow ?? false;
	return (
		<>
			{opened ? (
				<Activity mode={slow ? "hidden" : "visible"}>
					<WorkspaceView
						arrive={opened.arrive}
						blocked={blocked}
						entries={entries}
						entry={opened.entry}
						flushPage={flushPage}
						key={opened.key}
						layout={layout}
						onOpenFolder={folderSupport ? openFolder : null}
						onRemoveWorkspace={remove}
						onSwitchWorkspace={switchTo}
						pages={opened.pages}
						standIn={opened.standIn}
						stayed={stayed}
						workspace={opened.workspace}
					/>
				</Activity>
			) : null}
			{opening && slow ? (
				<OpeningWorkspace
					count={opening.count}
					entry={opening.entry}
					layout={layout}
					onCancel={
						opened || opening.entry.id !== OWN_PAGES.id
							? () => run.current?.stop.abort()
							: null
					}
				/>
			) : null}
			{opened || slow ? null : (
				<main className="h-svh" data-tauri-drag-region />
			)}
		</>
	);
}

/** Why a workspace did not open, and what to do about it. */
const sayWhy = (
	error: unknown,
	entry: WorkspaceEntry,
	{
		onBlocked,
		onRemove,
	}: {
		/** Offers to ask for permission, where the user was not asked yet. */
		onBlocked: (() => void) | null;
		onRemove: (() => Promise<void>) | null;
	}
) => {
	if (entry.id === OWN_PAGES.id) {
		toast.error("Ground's own pages could not be opened.");
		return;
	}
	if (isNamed(error, "NotAllowedError")) {
		if (onBlocked) {
			onBlocked();
		} else {
			toast.error(`Ground was not allowed to open ${entry.name}.`);
		}
		return;
	}
	if (!isNamed(error, "NotFoundError")) {
		toast.error(`${entry.name} could not be opened.`);
		return;
	}
	toast.error(
		entry.path
			? `${entry.name} was not found at ${entry.path}.`
			: `${entry.name} was not found.`,
		onRemove
			? {
					action: {
						label: "Remove from list",
						onClick: () => {
							onRemove().catch(() => undefined);
						},
					},
				}
			: undefined
	);
};
