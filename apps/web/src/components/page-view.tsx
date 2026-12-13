"use client";

import type { PageValue } from "@ground/core/model/content";
import type { DictationHandle } from "@ground/editor/lib/dictation";
import {
	type EditorValue,
	GroundEditor,
} from "@ground/editor/react/ground-editor";

import {
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { chatReady, useChatModel } from "@/lib/chat-model";
import { registerDictationTarget } from "@/lib/voice";
import {
	fileUrl,
	type OpenedPage,
	openPage,
	pageText,
	renamePage,
	type Workspace,
	writeText,
} from "@/lib/workspace";
import { editorAI } from "@/lib/write-ai";

export type SaveState = "error" | "saved" | "saving";

const SAVE_DELAY = 400;

/** One page: its title (the file name) and its body, saved to the Markdown file as you type. */
export function PageView({
	childTitles,
	flushRef,
	focusTitle,
	onOpenTitle,
	onRenamed,
	onSaved,
	onSaveState,
	path,
	workspace,
}: {
	childTitles: readonly string[];
	/** Set to a function that writes pending edits now, before the file moves. */
	flushRef?: RefObject<(() => Promise<void>) | null>;
	focusTitle: boolean;
	onOpenTitle: (title: string, url?: string) => void;
	onRenamed: (from: string, to: string) => void;
	/** After a page's text is written, with the text, so search can index it. */
	onSaved?: (path: string, text: string) => void;
	onSaveState: (state: SaveState) => void;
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
		save();
		let live = true;
		setError(null);
		openPage(workspace, path, childTitles).then(
			(opened) => {
				if (!live) {
					return;
				}
				pageRef.current = opened;
				value.current = opened.file.value;
				lastText.current = opened.text;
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

	const rename = async (title: string) => {
		const { current } = pageRef;
		if (!current || title.trim() === current.title) {
			return;
		}
		await save();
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
			setPage(renamed);
			onSaveState("saved");
			onRenamed(current.path, renamed.path);
		} catch {
			onSaveState("error");
		}
	};

	if (error) {
		return <p className="px-5 pt-8 text-muted-foreground md:px-24">{error}</p>;
	}
	if (!page) {
		return null;
	}
	return (
		<article className="mx-auto w-full max-w-[912px] px-5 pt-8 md:px-24 md:pt-20">
			<TitleInput
				autoFocus={focusTitle}
				key={`title-${loads}`}
				onCommit={rename}
				title={page.title}
			/>
			<GroundEditor
				ai={ai}
				key={`editor-${loads}`}
				onChange={(next) => {
					value.current = next as PageValue;
					if (timer.current) {
						clearTimeout(timer.current);
					}
					timer.current = setTimeout(save, SAVE_DELAY);
				}}
				onEditor={onEditor}
				openPage={onOpenTitle}
				resolveFile={resolveFile}
				value={page.file.value as EditorValue}
			/>
		</article>
	);
}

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
		<input
			aria-label="Page title"
			autoFocus={autoFocus}
			className="mb-2 w-full bg-transparent font-medium text-[30px] leading-[1.2] tracking-[-0.02em] outline-none placeholder:text-muted-foreground/60 md:text-[40px]"
			onBlur={() => onCommit(draft)}
			onChange={(event) => setDraft(event.target.value)}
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
			value={draft}
		/>
	);
}
