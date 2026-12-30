"use client";

import type { JsonValue, NoteMeta } from "@ground/core/files/front-matter";
import type { PageValue } from "@ground/core/model/content";
import type { DictationHandle } from "@ground/editor/lib/dictation";
import {
	type AddedFile,
	type CreatedSubpage,
	type EditorValue,
	GroundEditor,
	type LinkPage,
} from "@ground/editor/react/ground-editor";
import { mediaKind } from "@ground/markdown/urls";
import { cn } from "@ground/ui/lib/utils";
import {
	type RefObject,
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
import {
	createPage,
	type OpenedPage,
	openPage,
	pageText,
	pageWithMeta,
	renamePage,
	setNoteMeta,
} from "@/lib/pages";
import { usePart } from "@/lib/parts";
import { registerDictationTarget } from "@/lib/voice";
import {
	fileUrl,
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
 * written the next time that page opens, if the file still holds a text the
 * edit started from.
 */
const UNSAVED_KEY = "ground:unsaved";

interface Unsaved {
	/** Texts the file may hold if the edit did not reach it. */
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
 * Writes the text kept by `keepUnsaved` to its page, unless the file changed
 * since. Never rejects: a failed write keeps the entry for the next open.
 */
const recoverUnsaved = async (workspace: Workspace, path: string) => {
	const entry = unsavedFor(workspace, path);
	if (!entry) {
		return;
	}
	try {
		const now = await readText(workspace.root, path).catch(() => null);
		if (now !== null && now !== entry.text && entry.bases.includes(now)) {
			await writeText(workspace.root, path, entry.text);
		}
		keepUnsaved(null);
	} catch {
		// The page opens with what is on disk; the entry is tried again next time.
	}
};

/** One page: its title (the file name) and its body, saved to the Markdown file as you type. */
export function PageView({
	childTitles,
	flushRef,
	focusTitle,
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
	/** The last text known to be in the file (lastText may still be on its way). */
	const written = useRef("");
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

	const save = useCallback(() => {
		if (timer.current) {
			clearTimeout(timer.current);
			timer.current = null;
		}
		const { current } = pageRef;
		const next = value.current;
		if (!(current && next)) {
			return saving.current;
		}
		const text = pageText(current, next);
		if (text === lastText.current) {
			return saving.current;
		}
		lastText.current = text;
		onSaveState("saving");
		saving.current = saving.current
			.then(() => writeText(workspace.root, current.path, text))
			.then(
				() => {
					written.current = text;
					if (unsavedFor(workspace, current.path)?.text === text) {
						keepUnsaved(null);
					}
					onSaveState("saved");
					onSaved?.(current.path, text);
				},
				() => onSaveState("error")
			);
		return saving.current;
	}, [onSaved, onSaveState, workspace]);

	useEffect(() => {
		if (pageRef.current?.path === path) {
			return;
		}
		// Write the page being left before its value is replaced.
		let live = true;
		setError(null);
		save()
			.then(() => recoverUnsaved(workspace, path))
			.then(() => openPage(workspace, path, childTitles))
			.then(
				(opened) => {
					if (!live) {
						return;
					}
					pageRef.current = opened;
					value.current = opened.file.value;
					lastText.current = opened.text;
					written.current = opened.text;
					setPage(opened);
					loaded.current += 1;
					setLoads((count) => count + 1);
				},
				() => {
					if (live) {
						setError("This page could not be read from the folder.");
					}
				}
			);
		return () => {
			live = false;
		};
	}, [workspace, path, childTitles, save]);

	// Pick up edits made in another app when Ground comes back into focus.
	useEffect(() => {
		const reread = async () => {
			const { current } = pageRef;
			if (!current || timer.current || document.visibilityState !== "visible") {
				return;
			}
			await saving.current;
			const opened = await openPage(workspace, current.path, childTitles).catch(
				() => null
			);
			if (
				opened &&
				opened.text !== lastText.current &&
				!timer.current &&
				pageRef.current === current
			) {
				pageRef.current = opened;
				value.current = opened.file.value;
				lastText.current = opened.text;
				written.current = opened.text;
				setPage(opened);
				loaded.current += 1;
				setLoads((count) => count + 1);
			}
		};
		window.addEventListener("focus", reread);
		document.addEventListener("visibilitychange", reread);
		return () => {
			window.removeEventListener("focus", reread);
			document.removeEventListener("visibilitychange", reread);
		};
	}, [workspace, childTitles]);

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
			if (!(current && next)) {
				return;
			}
			const text = pageText(current, next);
			if (text !== written.current) {
				keepUnsaved({
					bases: [written.current, lastText.current],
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
		(handle: DictationHandle) => {
			const mine = loaded.current;
			return registerDictationTarget({
				handle,
				path: () =>
					loaded.current === mine ? (pageRef.current?.path ?? null) : null,
				workspace,
			});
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

	// The rename waits behind pending writes and later ones wait for it, so a
	// page opened right after reads the renamed files.
	const rename = (title: string) => {
		save();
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
				written.current = renamed.text;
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
				await writeText(workspace.root, next.path, next.text);
				written.current = next.text;
				onSaveState("saved");
				onSaved?.(next.path, next.text);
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
				<PageHeading meta={meta} onChange={changeMeta} onUpload={uploadImage}>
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
