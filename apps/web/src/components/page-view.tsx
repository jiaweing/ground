"use client";

import type { JsonValue, NoteMeta } from "@ground/core/files/front-matter";
import type { PageValue } from "@ground/core/model/content";
import type { PageHandle } from "@ground/editor/lib/page-update";
import {
	type AddedFile,
	type CreatedSubpage,
	type EditorValue,
	GroundEditor,
	type LinkPage,
} from "@ground/editor/react/ground-editor";
import { mergePages } from "@ground/markdown/merge";
import { mediaKind } from "@ground/markdown/urls";
import { cn } from "@ground/ui/lib/utils";
import {
	type RefObject,
	startTransition,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { databaseView } from "@/components/app-parts";
import { PageCover, PageHeading } from "@/components/page-header";
import { pageShown } from "@/lib/after-start";
import { chatReady, useChatModel } from "@/lib/chat-model";
import { onFolderChange } from "@/lib/folder-changes";
import {
	createPage,
	type OpenedPage,
	openPage,
	pageText,
	pageWithMeta,
	parsePage,
	renamePage,
	setNoteMeta,
} from "@/lib/pages";
import { usePart } from "@/lib/parts";
import { registerDictationTarget } from "@/lib/voice";
import {
	fileUrl,
	hasFile,
	readText,
	saveAttachment,
	saveImage,
	type Workspace,
	writeText,
} from "@/lib/workspace";
import { editorAI } from "@/lib/write-ai";

export type SaveState = "error" | "saved" | "saving";

const SAVE_DELAY = 400;

/**
 * Leaving the site or closing the tab right after an edit (a ticked to-do, a
 * folded toggle) can stop the save before it runs or cut the write off. When
 * the page is hidden, the text not yet on disk is kept here, synchronously, and
 * written the next time that page opens, beside what changed in the file since.
 */
const UNSAVED_KEY = "ground:unsaved";

interface Unsaved {
	/** The text the edit started from comes first. */
	bases: string[];
	path: string;
	text: string;
	workspace: string;
}

const readUnsaved = (): Unsaved | null => {
	try {
		return JSON.parse(localStorage.getItem(UNSAVED_KEY) ?? "null");
	} catch {
		return null;
	}
};

const keepUnsaved = (entry: Unsaved | null) => {
	try {
		if (entry) {
			localStorage.setItem(UNSAVED_KEY, JSON.stringify(entry));
		} else {
			localStorage.removeItem(UNSAVED_KEY);
		}
	} catch {
		// Storage full or blocked: the normal save still runs.
	}
};

const unsavedFor = (workspace: Workspace, path: string): Unsaved | null => {
	const entry = readUnsaved();
	return entry?.workspace === workspace.id && entry.path === path
		? entry
		: null;
};

/**
 * Writes the text kept by `keepUnsaved` to its page, beside what changed in the
 * file since. Never rejects: a failed write keeps the entry for the next open.
 */
const recoverUnsaved = async (workspace: Workspace, path: string) => {
	const entry = unsavedFor(workspace, path);
	if (!entry) {
		return;
	}
	try {
		const now = await readText(workspace.root, path).catch(() => null);
		const [base] = entry.bases;
		if (now !== null && base !== undefined) {
			const text = mergePages(base, entry.text, now);
			if (text !== now) {
				await writeText(workspace.root, path, text);
			}
		}
		keepUnsaved(null);
	} catch {
		// The page opens with what is on disk; the entry is tried again next time.
	}
};

/**
 * Whether nobody typed since the page was read from its file: looking at a page
 * does not write it again. `updated` is the body right after the last update.
 */
const isUntouched = (
	page: OpenedPage,
	value: PageValue,
	updated: PageValue | null
): boolean => value === page.file.value || value === updated;

/** One page: its title (the file name) and its body, saved to the Markdown file as you type. */
export function PageView({
	childTitles,
	flushRef,
	focusTitle,
	idRef,
	linkPage,
	onOpenNew,
	onOpenPath,
	onOpenTitle,
	onOpenUrl,
	onRenamed,
	onSaved,
	onSaveState,
	onIconChange,
	onTreeChange,
	path,
	workspace,
}: {
	childTitles: readonly string[];
	/** Set to a function that writes pending edits now, before the file moves. */
	flushRef?: RefObject<(() => Promise<void>) | null>;
	focusTitle: boolean;
	/** Set to the open page's id, by which it is found again when its file moves. */
	idRef?: RefObject<string | null>;
	/** Turns a page dragged in from the sidebar into a link, or null to refuse it. */
	linkPage?: LinkPage;
	/** Opens a subpage just made from the slash menu, with its title ready to type. */
	onOpenNew: (path: string) => void;
	onOpenPath: (path: string) => void;
	onOpenTitle: (title: string, url?: string) => void;
	/** Follows a link in the page: to a page, a file or a web address. */
	onOpenUrl: (url: string) => void;
	onRenamed: (from: string, to: string) => Promise<void>;
	/** After a page's text is written, with the text, so search can index it. */
	onSaved?: (path: string, text: string) => void;
	onSaveState: (state: SaveState) => void;
	/** After this page's icon changed, so the sidebar and breadcrumb show it. */
	onIconChange?: () => void;
	/** After pages under this one were added, renamed or trashed (database rows). */
	onTreeChange: () => void;
	path: string;
	workspace: Workspace;
}) {
	const [page, setPage] = useState<OpenedPage | null>(null);
	/** Changes on each page load, so the editor remounts for a new page but not on rename. */
	const [loads, setLoads] = useState(0);
	/** The same count, for callbacks that outlive a render. */
	const loaded = useRef(0);
	const [error, setError] = useState<string | null>(null);
	const pageRef = useRef<OpenedPage | null>(null);
	const value = useRef<PageValue | null>(null);
	const lastText = useRef("");
	/**
	 * The last text of the editor that is in the file (lastText may still be on its
	 * way). What the file holds beside it came from another app or device.
	 */
	const reached = useRef("");
	const editor = useRef<PageHandle | null>(null);
	/** The editor's blocks right after an update from the file, which is not typing. */
	const updated = useRef<PageValue | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const saving = useRef<Promise<void>>(Promise.resolve());
	const chat = useChatModel();
	const ready = chatReady(chat);
	const ai = useMemo(
		() =>
			ready && chat.settings
				? editorAI(chat.settings, () => pageRef.current?.title ?? "")
				: undefined,
		[ready, chat.settings]
	);

	/** Writes the page, beside what another app or device wrote to its file since. */
	const put = useCallback(
		async (to: string, text: string): Promise<string> => {
			const now = await readText(workspace.root, to).catch(() => null);
			const next = now === null ? text : mergePages(reached.current, text, now);
			if (next !== now) {
				await writeText(workspace.root, to, next);
			}
			reached.current = text;
			return next;
		},
		[workspace]
	);

	// Shows what another app or device wrote to the file. While something is being
	// typed this waits: the save that follows brings both together.
	const absorb = useCallback(async () => {
		const { current } = pageRef;
		if (!current || timer.current) {
			return;
		}
		if (lastText.current !== reached.current) {
			// A save failed before: what was typed goes first.
			await put(current.path, lastText.current);
			onSaveState("saved");
		}
		const opened = await openPage(workspace, current.path, childTitles).catch(
			() => null
		);
		const busy = timer.current !== null || pageRef.current !== current;
		if (!opened || busy || opened.text === lastText.current) {
			return;
		}
		const before = parsePage(lastText.current, current.path, childTitles);
		pageRef.current = opened;
		lastText.current = opened.text;
		reached.current = opened.text;
		setPage(opened);
		if (editor.current) {
			updated.current = editor.current.update(
				before.file.value as EditorValue,
				opened.file.value as EditorValue
			) as PageValue;
			value.current = updated.current;
		} else {
			value.current = opened.file.value;
			loaded.current += 1;
			setLoads(loaded.current);
		}
		onSaved?.(opened.path, opened.text);
	}, [childTitles, onSaved, onSaveState, put, workspace]);

	const reread = useCallback(() => {
		saving.current = saving.current.then(absorb).catch(() => undefined);
	}, [absorb]);
	/** For a save, which can end after the render it was made in. */
	const rereadRef = useRef(reread);
	useEffect(() => {
		rereadRef.current = reread;
	}, [reread]);

	const save = useCallback(() => {
		if (timer.current) {
			clearTimeout(timer.current);
			timer.current = null;
		}
		const { current } = pageRef;
		const next = value.current;
		if (!(current && next) || isUntouched(current, next, updated.current)) {
			return saving.current;
		}
		const text = pageText(current, next);
		if (text === lastText.current) {
			return saving.current;
		}
		lastText.current = text;
		onSaveState("saving");
		saving.current = saving.current
			.then(() => put(current.path, text))
			.then(
				(stored) => {
					if (unsavedFor(workspace, current.path)?.text === text) {
						keepUnsaved(null);
					}
					onSaveState("saved");
					onSaved?.(current.path, stored);
					if (stored !== text) {
						rereadRef.current();
					}
				},
				() => onSaveState("error")
			);
		return saving.current;
	}, [onSaved, onSaveState, put, workspace]);

	/** The open page is at `to` now when another device renamed or moved it. */
	const follow = useCallback(
		async (to: string): Promise<boolean> => {
			const { current } = pageRef;
			const id = current?.file.frontMatter.meta.id;
			if (!(current && id) || (await hasFile(workspace, current.path))) {
				return false;
			}
			const opened = await openPage(workspace, to, []).catch(() => null);
			if (opened?.file.frontMatter.meta.id !== id) {
				return false;
			}
			pageRef.current = { ...current, path: to, title: opened.title };
			setPage(pageRef.current);
			return true;
		},
		[workspace]
	);

	useEffect(() => {
		if (pageRef.current?.path === path) {
			return;
		}
		let live = true;
		setError(null);
		const load = async () => {
			await saving.current;
			if (await follow(path)) {
				save();
				rereadRef.current();
				return;
			}
			// Write the page being left before its value is replaced.
			await save();
			await recoverUnsaved(workspace, path);
			const opened = await openPage(workspace, path, childTitles);
			if (!live) {
				return;
			}
			const first = pageRef.current === null;
			pageRef.current = opened;
			value.current = opened.file.value;
			updated.current = null;
			lastText.current = opened.text;
			reached.current = opened.text;
			loaded.current += 1;
			const show = () => {
				setPage(opened);
				setLoads(loaded.current);
			};
			// The first editor is built in short steps, so a slow phone still answers.
			// After that the old page would stay open to typing while its path and
			// text here are already the next page's.
			if (first) {
				startTransition(show);
			} else {
				show();
			}
		};
		load().catch(() => {
			if (live) {
				setError("This page could not be read from the folder.");
			}
		});
		return () => {
			live = false;
		};
	}, [workspace, path, childTitles, follow, save]);

	// Pick up edits made in another app when Ground comes back into focus, and
	// what sync brings in while it is in front.
	useEffect(() => {
		const look = () => {
			if (document.visibilityState === "visible") {
				reread();
			}
		};
		const stop = onFolderChange(look);
		window.addEventListener("focus", look);
		document.addEventListener("visibilitychange", look);
		return () => {
			stop();
			window.removeEventListener("focus", look);
			document.removeEventListener("visibilitychange", look);
		};
	}, [reread]);

	// Write what is pending when leaving the page.
	useEffect(
		() => () => {
			save();
		},
		[save]
	);

	// Leaving the site, closing the tab or switching apps: keep what is not on
	// disk yet (see recoverUnsaved) and start writing it now, not after the delay.
	useEffect(() => {
		const leave = () => {
			const { current } = pageRef;
			const next = value.current;
			if (!(current && next) || isUntouched(current, next, updated.current)) {
				return;
			}
			const text = pageText(current, next);
			if (text !== reached.current) {
				keepUnsaved({
					bases: [reached.current],
					path: current.path,
					text,
					workspace: workspace.id,
				});
			}
			save();
		};
		const onVisibility = () => {
			if (document.visibilityState === "hidden") {
				leave();
			}
		};
		window.addEventListener("pagehide", leave);
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			window.removeEventListener("pagehide", leave);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [save, workspace]);

	useEffect(() => {
		if (!flushRef) {
			return;
		}
		flushRef.current = save;
		return () => {
			flushRef.current = null;
		};
	}, [flushRef, save]);

	// Dictation puts its words into this editor while it shows its page.
	const onEditor = useCallback(
		(handle: PageHandle) => {
			editor.current = handle;
			const mine = loaded.current;
			const stop = registerDictationTarget({
				handle,
				path: () =>
					loaded.current === mine ? (pageRef.current?.path ?? null) : null,
				workspace,
			});
			return () => {
				stop();
				if (editor.current === handle) {
					editor.current = null;
				}
			};
		},
		[workspace]
	);

	const resolveFile = useCallback(
		(url: string) => fileUrl(workspace, path, url),
		[workspace, path]
	);

	// A pasted or dropped image or file is saved to attachments/ and embedded.
	const addFile = useCallback(
		async (file: File): Promise<AddedFile | null> => {
			const kind = mediaKind(file.name || "image.png");
			if (kind === "note") {
				return null;
			}
			const name = await saveAttachment(workspace, file);
			return { kind, name, url: name };
		},
		[workspace]
	);

	// "Page" in the slash menu: the subpage is made here, its block goes in
	// the body, and once that is saved the subpage opens.
	const createSubpage =
		useCallback(async (): Promise<CreatedSubpage | null> => {
			const { current } = pageRef;
			if (!current) {
				return null;
			}
			const made = await createPage(
				workspace,
				{ kind: "page", path: current.path },
				undefined,
				false
			);
			return {
				open: () => {
					save().then(() => onOpenNew(made.path));
				},
				title: made.title,
			};
		}, [workspace, save, onOpenNew]);

	const rows = page?.file.frontMatter.meta.database ?? null;
	const { failed: noTable, part: database } = usePart(
		databaseView,
		rows !== null
	);
	const schema = useMemo(
		() => database?.databaseSchemaOf(rows) ?? null,
		[database, rows]
	);
	const views = useMemo(() => database?.viewsOf(rows) ?? [], [database, rows]);

	// The `.base` file beside a database follows a rename, or a schema that
	// changed elsewhere, when the database is opened.
	const shownPath = page?.path ?? null;
	useEffect(() => {
		if (database && shownPath) {
			saving.current = saving.current
				.then(() => {
					const { current } = pageRef;
					return current?.path === shownPath
						? database.syncBaseFile(
								workspace,
								shownPath,
								current.file.frontMatter.meta.database,
								false
							)
						: undefined;
				})
				.catch(() => undefined);
		}
	}, [database, shownPath, workspace]);

	useEffect(() => {
		if (page || error) {
			pageShown();
		}
	}, [page, error]);

	const shownId = page?.file.frontMatter.meta.id ?? null;
	useEffect(() => {
		if (!idRef) {
			return;
		}
		idRef.current = shownId;
		return () => {
			idRef.current = null;
		};
	}, [idRef, shownId]);

	// The rename waits behind pending writes and later ones wait for it, so a
	// page opened right after reads the renamed files.
	const rename = (title: string) => {
		save();
		reread();
		saving.current = saving.current.then(async () => {
			const { current } = pageRef;
			if (!current || title.trim() === current.title) {
				return;
			}
			onSaveState("saving");
			try {
				const renamed = await renamePage(
					workspace,
					current,
					value.current ?? current.file.value,
					title
				);
				pageRef.current = renamed;
				lastText.current = renamed.text;
				reached.current = renamed.text;
				setPage(renamed);
				onSaveState("saved");
				await onRenamed(current.path, renamed.path);
			} catch {
				onSaveState("error");
			}
		});
	};

	// An icon or cover change: written behind pending body saves, with the body.
	const changeMeta = (edit: (meta: NoteMeta) => NoteMeta) => {
		save();
		reread();
		saving.current = saving.current.then(async () => {
			const { current } = pageRef;
			if (!current) {
				return;
			}
			const before = current.file.frontMatter.meta;
			const next = pageWithMeta(
				current,
				value.current ?? current.file.value,
				edit(before)
			);
			pageRef.current = next;
			lastText.current = next.text;
			setPage(next);
			onSaveState("saving");
			try {
				const stored = await put(next.path, next.text);
				onSaveState("saved");
				onSaved?.(next.path, stored);
				if (stored !== next.text) {
					rereadRef.current();
				}
				if (next.file.frontMatter.meta.icon !== before.icon) {
					onIconChange?.();
				}
			} catch {
				onSaveState("error");
			}
		});
	};

	const uploadImage = (file: File) => saveImage(workspace, file);

	// A database's views live next to its properties in the `database` key.
	// `forPath` is the database they belong to: edits still waiting when that
	// page is left are written to its file, not to the page opened next.
	// Views that needed a property the database had not, bring it in `added`.
	const changeViews = (next: unknown, added: unknown[], forPath: string) => {
		let changed: JsonValue = null;
		const edit = (before: NoteMeta): NoteMeta => {
			const old = before.database;
			const kept =
				old && typeof old === "object" && !Array.isArray(old) ? old : {};
			const saved = JSON.parse(JSON.stringify({ added, next })) as {
				added: JsonValue[];
				next: JsonValue;
			};
			const properties = Array.isArray(kept.properties) ? kept.properties : [];
			changed = {
				...kept,
				properties: [...properties, ...saved.added],
				views: saved.next,
			};
			return { ...before, database: changed };
		};
		if (pageRef.current?.path === forPath) {
			changeMeta(edit);
		} else {
			saving.current = saving.current
				.then(() => setNoteMeta(workspace, forPath, edit))
				.catch(() => onSaveState("error"));
		}
		saving.current = saving.current
			.then(() => database?.syncBaseFile(workspace, forPath, changed, true))
			.catch(() => undefined);
	};

	if (error) {
		return <p className="px-5 pt-8 text-muted-foreground md:px-24">{error}</p>;
	}
	if (!page) {
		return null;
	}
	const { meta } = page.file.frontMatter;
	// A database page takes the full width, so its columns fit.
	const waiting = rows !== null && !database;
	const column = schema || waiting ? "max-w-[1440px]" : "max-w-[912px]";
	return (
		<>
			{meta.cover ? (
				// The cover reaches a little past the text on each side, so the icon sits inside its corner.
				<div
					className={cn("mx-auto w-full px-3 pt-1 md:px-18 md:pt-2", column)}
					data-slot="page-cover"
				>
					<PageCover
						cover={meta.cover}
						onChange={changeMeta}
						onUpload={uploadImage}
					/>
				</div>
			) : null}
			<article
				className={cn(
					"mx-auto w-full px-5 md:px-24",
					headerSpace(meta),
					column
				)}
			>
				<PageHeading
					meta={meta}
					onChange={changeMeta}
					onUpload={uploadImage}
					workspace={workspace}
				>
					<TitleInput
						autoFocus={focusTitle}
						key={`title-${loads}`}
						onCommit={rename}
						title={page.title}
					/>
				</PageHeading>
				{noTable ? (
					<p className="pb-4 text-muted-foreground text-sm">
						The table did not load. Check your connection and open the page
						again.
					</p>
				) : null}
				{database && schema ? (
					<database.DatabaseView
						key={page.path}
						onChanged={onTreeChange}
						onOpenRow={onOpenPath}
						onViewsChange={(next, added) =>
							changeViews(
								next.map(database.viewToFrontMatter),
								added,
								page.path
							)
						}
						path={page.path}
						schema={schema}
						views={views}
						workspace={workspace}
					/>
				) : null}
				<GroundEditor
					addFile={addFile}
					ai={ai}
					createSubpage={createSubpage}
					key={`editor-${loads}`}
					linkPage={linkPage}
					onChange={(next) => {
						if (next === updated.current) {
							return;
						}
						value.current = next as PageValue;
						if (timer.current) {
							clearTimeout(timer.current);
						}
						timer.current = setTimeout(save, SAVE_DELAY);
					}}
					onEditor={onEditor}
					openPage={onOpenTitle}
					openUrl={onOpenUrl}
					resolveFile={resolveFile}
					value={page.file.value as EditorValue}
				/>
			</article>
		</>
	);
}

/** Room above the heading: an icon overlaps the cover; without a cover the page starts lower. */
const headerSpace = (meta: NoteMeta): string => {
	if (!meta.cover) {
		return "pt-8 md:pt-20";
	}
	return meta.icon ? "pt-0" : "pt-5 md:pt-8";
};

function TitleInput({
	autoFocus,
	onCommit,
	title,
}: {
	autoFocus: boolean;
	onCommit: (title: string) => void;
	title: string;
}) {
	const [draft, setDraft] = useState(title);
	const [shown, setShown] = useState(title);
	if (shown !== title) {
		// Renamed elsewhere, as on another device.
		setShown(title);
		if (draft === shown) {
			setDraft(title);
		}
	}
	/** A new page opens with its starting name selected, so typing replaces it. */
	const selectOnFocus = useRef(autoFocus);
	return (
		// A long title wraps. The hidden copy gives the box its height; the field lies over it.
		<div className="mb-2 grid font-medium text-[30px] leading-[1.2] tracking-[-0.02em] md:text-[40px]">
			<span
				aria-hidden="true"
				className="wrap-anywhere invisible col-start-1 row-start-1 whitespace-pre-wrap"
			>
				{`${draft || "Untitled"} `}
			</span>
			<textarea
				aria-label="Page title"
				autoFocus={autoFocus}
				className="wrap-anywhere col-start-1 row-start-1 block w-full resize-none overflow-hidden whitespace-pre-wrap bg-transparent p-0 outline-none placeholder:text-muted-foreground/60"
				onBlur={() => onCommit(draft)}
				onChange={(event) =>
					// One line of text: a pasted line break becomes a space.
					setDraft(event.target.value.replace(/\s*\n\s*/g, " "))
				}
				onFocus={(event) => {
					if (selectOnFocus.current) {
						selectOnFocus.current = false;
						event.currentTarget.select();
					}
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.nativeEvent.isComposing) {
						event.preventDefault();
						// Enter saves the title and moves on to the first block.
						const body = event.currentTarget
							.closest("article")
							?.querySelector<HTMLElement>('[contenteditable="true"]');
						event.currentTarget.blur();
						body?.focus();
					}
				}}
				placeholder="Untitled"
				rows={1}
				value={draft}
			/>
		</div>
	);
}
