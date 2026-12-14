"use client";

import { Dialog } from "@ground/ui/components/dialog";
import { Drawer } from "@ground/ui/components/drawer";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { usePhone } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import {
	ArrowUpIcon,
	CopyIcon,
	FileTextIcon,
	HistoryIcon,
	RotateCcwIcon,
	SparklesIcon,
	SquareIcon,
	SquarePenIcon,
	XIcon,
} from "lucide-react";
import {
	type KeyboardEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { AnswerText, CITE_CHIP } from "@/components/answer-text";
import { askShortcut } from "@/components/command-palette";
import { ProgressBar } from "@/components/progress-bar";
import {
	type AskScope,
	answer,
	type Chat,
	citedRows,
	loadChats,
	newChat,
	saveChat,
	type Turn,
	useMedia,
} from "@/lib/ask";
import { chatReady, useChatModel } from "@/lib/chat-model";
import { useLocalChat } from "@/lib/local-chat";
import type { TreeNode, Workspace } from "@/lib/workspace";

const HIGHLIGHT_MS = 1000;
const FIND_TRIES = 20;
const FIND_EVERY_MS = 100;
const MATCH_CHARS = 48;
const SCOPE_KEY = "ground:ask-scope";
const SPACES = /\s+/g;

const squash = (text: string) => text.replace(SPACES, " ").trim().toLowerCase();

/**
 * Scrolls the open page to the block holding `line` and holds the selection
 * colour on it for a second. The page may still be loading, so it looks a few
 * times before giving up.
 */
const showLine = (line: string) => {
	const want = squash(line).slice(0, MATCH_CHARS);
	let tries = 0;
	const look = () => {
		const blocks = document.querySelectorAll<HTMLElement>(
			'[data-slot="page-column"] [data-slate-editor] [data-slate-node="element"]'
		);
		const hit = [...blocks]
			.reverse()
			.find((block) => squash(block.textContent ?? "").includes(want));
		if (hit) {
			hit.scrollIntoView({ behavior: "smooth", block: "center" });
			hit.style.transition = "background-color 200ms";
			hit.style.backgroundColor = "var(--selection)";
			hit.style.borderRadius = "4px";
			setTimeout(() => {
				hit.style.backgroundColor = "";
			}, HIGHLIGHT_MS);
			return;
		}
		tries += 1;
		if (tries < FIND_TRIES) {
			setTimeout(look, FIND_EVERY_MS);
		}
	};
	setTimeout(look, FIND_EVERY_MS);
};

/**
 * Ask AI (docs/design/app-ui.md, AI chat): questions about the notes, answered
 * by the user's chat model with numbered citations. A 400 px right panel on wide
 * windows, a right side sheet under 1100 px and on phones.
 */
export function AskPanel({
	currentPath,
	onOpenChange,
	onOpenPage,
	open,
	tree,
	workspace,
}: {
	currentPath: string | null;
	onOpenChange: (open: boolean) => void;
	onOpenPage: (path: string) => void;
	open: boolean;
	tree: readonly TreeNode[];
	workspace: Workspace;
}) {
	const wide = useMedia("(min-width: 1100px)");
	const phone = usePhone();
	const saved = useChatModel();
	const { settings } = saved;
	const ready = chatReady(saved);
	const [chat, setChat] = useState<Chat>(newChat);
	const [past, setPast] = useState<Chat[]>([]);
	const [draft, setDraft] = useState("");
	const [scope, setScope] = useState<AskScope>("all");
	const [busy, setBusy] = useState(false);
	const abortRef = useRef<AbortController | null>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		if (open) {
			setPast(loadChats(workspace));
			// "This page" or "All pages" stays as it was left, also after a reload.
			const savedScope = localStorage.getItem(SCOPE_KEY);
			if (savedScope === "all" || savedScope === "page") {
				setScope(savedScope);
			}
			requestAnimationFrame(() => inputRef.current?.focus());
		}
	}, [open, workspace]);

	// Ctrl J (Cmd J on a Mac) opens and closes it once a chat model answers.
	useEffect(() => {
		if (!ready) {
			return;
		}
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (
				event.key.toLowerCase() === "j" &&
				(event.metaKey || event.ctrlKey) &&
				!event.shiftKey &&
				!event.altKey
			) {
				event.preventDefault();
				event.stopPropagation();
				onOpenChange(!open);
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [ready, open, onOpenChange]);

	// A new workspace starts a new chat.
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset on workspace change only
	useEffect(() => {
		abortRef.current?.abort();
		setChat(newChat());
	}, [workspace]);

	// Follow the answer as it streams, unless the reader scrolled up.
	const turnCount = chat.turns.length;
	const lastAnswer = chat.turns.at(-1)?.answer.length ?? 0;
	// biome-ignore lint/correctness/useExhaustiveDependencies: scroll as the last answer grows
	useEffect(() => {
		const box = scrollRef.current;
		if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 120) {
			box.scrollTop = box.scrollHeight;
		}
	}, [turnCount, lastAnswer]);

	const run = useCallback(
		async (base: Chat, turn: Turn) => {
			if (!settings) {
				return;
			}
			const earlier = base.turns;
			const abort = new AbortController();
			abortRef.current?.abort();
			abortRef.current = abort;
			setBusy(true);
			const start: Chat = {
				...base,
				title: base.title || turn.question,
				turns: [...earlier, turn],
				updated: Date.now(),
			};
			setChat(start);
			try {
				const done = await answer(
					settings,
					workspace,
					tree,
					currentPath,
					earlier,
					turn,
					(next) =>
						setChat((old) =>
							old.id === start.id ? { ...old, turns: [...earlier, next] } : old
						),
					abort.signal
				);
				const finished = { ...start, turns: [...earlier, done] };
				saveChat(workspace, finished);
				setPast(loadChats(workspace));
			} catch (error) {
				setChat((old) =>
					old.id === start.id
						? {
								...old,
								turns: [
									...earlier,
									{
										...turn,
										error:
											error instanceof Error ? error.message : String(error),
									},
								],
							}
						: old
				);
			} finally {
				if (abortRef.current === abort) {
					abortRef.current = null;
					setBusy(false);
				}
			}
		},
		[settings, workspace, tree, currentPath]
	);

	const send = () => {
		const question = draft.trim();
		if (!question || busy) {
			return;
		}
		setDraft("");
		run(chat, {
			answer: "",
			error: null,
			id: crypto.randomUUID(),
			question,
			scope,
			sources: [],
		});
	};

	const retry = (index: number) => {
		const turn = chat.turns[index];
		if (!turn || busy) {
			return;
		}
		run(
			{ ...chat, turns: chat.turns.slice(0, index) },
			{ ...turn, answer: "", error: null, sources: [] }
		);
	};

	const stop = () => {
		abortRef.current?.abort();
		abortRef.current = null;
		setBusy(false);
	};

	const startNew = () => {
		stop();
		setChat(newChat());
		setDraft("");
		inputRef.current?.focus();
	};

	const onClose = () => onOpenChange(false);

	const openSource = (path: string, line: string | null) => {
		onOpenPage(path);
		if (!wide) {
			onClose();
		}
		if (line) {
			showLine(line);
		}
	};

	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (
			event.key === "Enter" &&
			!event.shiftKey &&
			!event.nativeEvent.isComposing
		) {
			event.preventDefault();
			send();
		}
	};

	const header = (
		<div
			className="flex h-11 pointer-coarse:h-12 shrink-0 items-center gap-1 pr-2 pl-4"
			data-tauri-drag-region
		>
			<h2 className="m-0 flex-1 font-medium text-sm" data-tauri-drag-region>
				Ask AI
			</h2>
			<button
				aria-label="New chat"
				className={ICON_BUTTON}
				onClick={startNew}
				title="New chat"
				type="button"
			>
				<SquarePenIcon className="size-4" />
			</button>
			<DropdownMenu>
				<DropdownMenuTrigger
					aria-label="Past chats"
					className={ICON_BUTTON}
					disabled={past.length === 0}
					title="Past chats"
				>
					<HistoryIcon className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-64">
					{past.map((old) => (
						<DropdownMenuItem
							key={old.id}
							onClick={() => {
								stop();
								setChat(old);
							}}
						>
							<span className="truncate">{old.title}</span>
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
			<button
				aria-label="Close"
				className={ICON_BUTTON}
				onClick={onClose}
				title={`Close (${askShortcut()})`}
				type="button"
			>
				<XIcon className="size-4" />
			</button>
		</div>
	);

	const thread = (
		<div className="flex flex-col gap-5 px-4 pt-2 pb-4">
			{chat.turns.map((turn, index) => (
				<TurnView
					busy={busy && index === chat.turns.length - 1}
					key={turn.id}
					onOpenSource={openSource}
					onRetry={() => retry(index)}
					turn={turn}
				/>
			))}
		</div>
	);

	const composer = (
		<div className="shrink-0 px-3 pt-1 pb-3">
			<div className="flex flex-col gap-1.5 rounded-3xl bg-muted p-2.5">
				<textarea
					aria-label="Question"
					className="max-h-[132px] min-h-[22px] w-full resize-none bg-transparent px-1 text-sm leading-[22px] outline-none [field-sizing:content] placeholder:text-muted-foreground"
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={onKeyDown}
					placeholder="Ask about your notes"
					ref={inputRef}
					rows={1}
					value={draft}
				/>
				<div className="flex items-center justify-between">
					<button
						className="tap-around relative h-6 pointer-coarse:h-8 rounded-full bg-background pointer-coarse:px-3 px-2.5 text-muted-foreground text-xs hover:text-foreground disabled:opacity-50"
						disabled={!currentPath && scope === "all"}
						onClick={() => {
							const next = scope === "all" ? "page" : "all";
							setScope(next);
							localStorage.setItem(SCOPE_KEY, next);
						}}
						title={
							scope === "all"
								? "Answer from the open page only"
								: "Answer from every page"
						}
						type="button"
					>
						{scope === "all" ? "All pages" : "This page"}
					</button>
					{busy ? (
						<button
							aria-label="Stop"
							className="tap-around relative flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
							onClick={stop}
							type="button"
						>
							<SquareIcon className="size-3 fill-current" />
						</button>
					) : (
						<button
							aria-label="Send"
							className="tap-around relative flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
							disabled={!draft.trim()}
							onClick={send}
							type="button"
						>
							<ArrowUpIcon className="size-4" />
						</button>
					)}
				</div>
			</div>
		</div>
	);

	if (!ready) {
		return null;
	}
	if (phone) {
		return (
			<Dialog
				className="h-(--bottom-drawer-max-height)"
				description="Ask about your notes. Answers name the pages they come from."
				onOpenChange={onOpenChange}
				open={open}
				title="Ask AI"
			>
				{header}
				<div
					className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
					ref={scrollRef}
				>
					{thread}
				</div>
				{composer}
			</Dialog>
		);
	}
	if (!wide) {
		return (
			<Drawer
				className="w-[min(92vw,400px)]"
				footer={composer}
				header={header}
				label="Ask AI"
				onClose={onClose}
				open={open}
				side="right"
			>
				{thread}
			</Drawer>
		);
	}
	if (!open) {
		return null;
	}
	return (
		<aside
			aria-label="Ask AI"
			className="flex h-svh w-[400px] shrink-0 flex-col bg-sidebar"
			data-slot="ask-panel"
		>
			{header}
			<div className="min-h-0 flex-1 overflow-y-auto" ref={scrollRef}>
				{thread}
			</div>
			{composer}
		</aside>
	);
}

/** The top bar button for Ask AI, shown once a chat model answers. */
export function AskButton({
	className,
	onClick,
	open,
}: {
	className: string;
	onClick: () => void;
	open: boolean;
}) {
	const ready = chatReady(useChatModel());
	if (!ready) {
		return null;
	}
	return (
		<button
			aria-label="Ask AI"
			aria-pressed={open}
			className={cn(className, open && "bg-accent text-foreground")}
			onClick={onClick}
			title={`Ask AI (${askShortcut()})`}
			type="button"
		>
			<SparklesIcon className="size-4" />
		</button>
	);
}

const ICON_BUTTON =
	"tap flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent disabled:opacity-40 disabled:hover:bg-transparent";

function TurnView({
	busy,
	onOpenSource,
	onRetry,
	turn,
}: {
	busy: boolean;
	onOpenSource: (path: string, line: string | null) => void;
	onRetry: () => void;
	turn: Turn;
}) {
	const [copied, setCopied] = useState(false);
	const rows = citedRows(turn);
	const { downloading } = useLocalChat();
	const cite = (n: number) => {
		const source = turn.sources[n - 1];
		if (source) {
			const row = rows.find((entry) => entry.source.n === n);
			onOpenSource(source.path, row?.line ?? null);
		}
	};
	const copy = () => {
		navigator.clipboard.writeText(turn.answer).then(() => {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		});
	};
	return (
		<div className="group flex flex-col gap-3">
			<p className="m-0 max-w-[85%] self-end whitespace-pre-wrap rounded-3xl bg-muted px-4 py-2 text-sm leading-[22px]">
				{turn.question}
			</p>
			{turn.answer ? (
				<AnswerText
					markdown={turn.answer}
					onCite={cite}
					sourceCount={turn.sources.length}
				/>
			) : null}
			{busy && !turn.answer && !turn.error && downloading ? (
				<div className="flex flex-col gap-1.5">
					<span className="text-muted-foreground text-sm">
						Downloading the chat model, once
					</span>
					<ProgressBar
						label="Downloading the chat model"
						value={downloading.loaded / Math.max(1, downloading.total)}
					/>
				</div>
			) : null}
			{busy && !turn.answer && !turn.error && !downloading ? (
				<p className="m-0 text-muted-foreground text-sm">
					{turn.sources.length > 0
						? `Reading ${turn.sources.length} ${turn.sources.length === 1 ? "page" : "pages"}`
						: "Looking through your pages"}
				</p>
			) : null}
			{turn.error ? (
				<div className="flex items-center gap-2">
					<p className="m-0 min-w-0 flex-1 text-[13px] text-destructive">
						{turn.error}
					</p>
					<button
						className="tap-h h-8 shrink-0 rounded-full bg-muted px-3 font-medium text-[13px] hover:bg-accent"
						onClick={onRetry}
						type="button"
					>
						Try again
					</button>
				</div>
			) : null}
			{rows.length > 0 && !busy ? (
				<div className="flex flex-col gap-0.5">
					<span className="text-muted-foreground text-xs">Sources</span>
					{rows.map(({ line, source }) => (
						<button
							className="tap-h flex h-8 min-w-0 items-center gap-2 rounded-2xl px-2 text-left text-[13px] hover:bg-accent"
							key={source.n}
							onClick={() => onOpenSource(source.path, line)}
							type="button"
						>
							<span className={CITE_CHIP}>{source.n}</span>
							<FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
							<span className="shrink-0 truncate">{source.title}</span>
							{line ? (
								<span className="min-w-0 truncate text-muted-foreground">
									{line}
								</span>
							) : null}
						</button>
					))}
				</div>
			) : null}
			{turn.answer && !busy && !turn.error ? (
				<div
					className={cn(
						"flex gap-1 transition-opacity",
						"[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100"
					)}
				>
					<button
						aria-label={copied ? "Copied" : "Copy"}
						className={ICON_BUTTON}
						onClick={copy}
						title={copied ? "Copied" : "Copy"}
						type="button"
					>
						<CopyIcon className="size-3.5" />
					</button>
					<button
						aria-label="Retry"
						className={ICON_BUTTON}
						onClick={onRetry}
						title="Retry"
						type="button"
					>
						<RotateCcwIcon className="size-3.5" />
					</button>
				</div>
			) : null}
		</div>
	);
}
