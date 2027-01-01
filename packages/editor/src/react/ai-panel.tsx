"use client";

import { Button } from "@ground/ui/components/button";
import { DrawerHandle } from "@ground/ui/components/drawer-handle";
import { usePhoneDrawer } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import { ArrowUpIcon, SparklesIcon, SquareIcon } from "lucide-react";
import type { PathRef, RangeRef, TElement, Value } from "platejs";
import {
	type PlateEditor,
	useEditorReadOnly,
	useEditorRef,
	useEditorSelection,
} from "platejs/react";
import {
	type CSSProperties,
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import {
	type AIAction,
	cleanReply,
	EDIT_ACTIONS,
	type EditorAI,
	pageAround,
	pageWhole,
	promptMarkdown,
	WRITE_ACTIONS,
} from "../lib/ai";
import { matchesQuery } from "../lib/blocks";
import { focusEditor } from "./block-transforms";

/** Where AI text goes, fixed when the panel opens. */
export interface AITarget {
	/** The top-level block new text goes after (or replaces, when empty). */
	block: PathRef;
	/** An edit works on selected text; a write adds new text at the cursor. */
	mode: "edit" | "write";
	page: string;
	/** The selected range, for an edit. */
	range: RangeRef | null;
	/** The block is empty, so new text replaces it. */
	replaceEmpty: boolean;
	selection: string | null;
}

/** The target for the editor's selection now, or null when there is none. */
export const aiTarget = (
	editor: PlateEditor,
	ai: EditorAI,
	mode: AITarget["mode"]
): AITarget | null => {
	const { selection } = editor;
	const edges = selection ? editor.api.edges(selection) : undefined;
	if (!(selection && edges)) {
		return null;
	}
	const [start, end] = edges;
	const children = editor.children as Value;
	const index = end.path[0] ?? 0;
	const node = children[index] as TElement | undefined;
	const block = editor.api.pathRef([index]);
	if (mode === "edit") {
		const fragment = editor.api.fragment(selection) as Value;
		return {
			block,
			mode,
			page: pageWhole(ai.toMarkdown(children)),
			range: editor.api.rangeRef(selection),
			replaceEmpty: false,
			selection: promptMarkdown(ai.toMarkdown(fragment)),
		};
	}
	const replaceEmpty = Boolean(node && editor.api.isEmpty(node));
	const first = start.path[0] ?? 0;
	const cut = replaceEmpty ? first : index + 1;
	return {
		block,
		mode,
		page: pageAround(
			ai.toMarkdown(children.slice(0, cut)),
			ai.toMarkdown(children.slice(index + 1))
		),
		range: null,
		replaceEmpty,
		selection: null,
	};
};

/** Lets go of the target's refs once the panel closes. */
export const releaseTarget = (target: AITarget): void => {
	target.block.unref();
	target.range?.unref();
};

/** Puts the blocks in the page: below the target block, in place of it when empty, or over the selection. */
const applyBlocks = (
	editor: PlateEditor,
	target: AITarget,
	blocks: Value,
	replace: boolean
) => {
	const range = target.range?.current;
	if (replace && range) {
		editor.tf.select(range);
		editor.tf.insertFragment(blocks);
		focusEditor(editor);
		return;
	}
	const index = target.block.current?.[0] ?? editor.children.length - 1;
	const at = target.replaceEmpty ? index : index + 1;
	editor.tf.withoutNormalizing(() => {
		if (target.replaceEmpty) {
			editor.tf.removeNodes({ at: [index] });
		}
		editor.tf.insertNodes(blocks, { at: [at] });
	});
	const end = editor.api.end([at + blocks.length - 1]);
	if (end) {
		editor.tf.select(end);
	}
	focusEditor(editor);
};

type Phase = "done" | "error" | "prompt" | "writing";

interface Round {
	instruction: string;
	reply: string;
}

const GAP = 8;
const PANEL_WIDTH = 560;
const PANEL_MAX_HEIGHT = 420;

const targetRect = (editor: PlateEditor, target: AITarget): DOMRect | null => {
	const range = target.range?.current;
	if (range) {
		return editor.api.toDOMRange(range)?.getBoundingClientRect() ?? null;
	}
	const path = target.block.current;
	const node = path ? editor.api.node(path)?.[0] : undefined;
	return node
		? (editor.api.toDOMNode(node)?.getBoundingClientRect() ?? null)
		: null;
};

/**
 * Under (or over) the target. With no target on screen it sits at the bottom;
 * on phones CSS pins it as a bottom drawer above the keyboard instead.
 */
const placePanel = (rect: DOMRect | null): CSSProperties => {
	const viewport = window.visualViewport;
	const height = viewport?.height ?? window.innerHeight;
	const width = window.innerWidth;
	if (!rect) {
		const keyboard = window.innerHeight - height - (viewport?.offsetTop ?? 0);
		return {
			bottom: Math.max(keyboard, 0) + GAP,
			left: GAP,
			maxHeight: Math.min(PANEL_MAX_HEIGHT, height * 0.6),
			width: width - GAP * 2,
		};
	}
	const panelWidth = Math.min(Math.max(rect.width, 400), PANEL_WIDTH);
	const left = Math.max(GAP, Math.min(rect.left, width - panelWidth - GAP));
	const below = height - rect.bottom - GAP * 2;
	const above = rect.top - GAP * 2;
	const showAbove = below < 240 && above > below;
	return {
		left,
		maxHeight: Math.max(
			Math.min(PANEL_MAX_HEIGHT, showAbove ? above : below),
			160
		),
		width: panelWidth,
		...(showAbove
			? { bottom: height - rect.top + GAP }
			: { top: rect.bottom + GAP }),
	};
};

function usePanelStyle(
	editor: PlateEditor,
	target: AITarget,
	tick: unknown
): CSSProperties | null {
	const [style, setStyle] = useState<CSSProperties | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tick` re-places the panel as its content grows
	useLayoutEffect(() => {
		const place = () => setStyle(placePanel(targetRect(editor, target)));
		place();
		window.addEventListener("resize", place);
		window.addEventListener("scroll", place, true);
		window.visualViewport?.addEventListener("resize", place);
		return () => {
			window.removeEventListener("resize", place);
			window.removeEventListener("scroll", place, true);
			window.visualViewport?.removeEventListener("resize", place);
		};
	}, [editor, target, tick]);
	return style;
}

const HEADING = /^#{1,6}\s+/;
const TODO = /^(\s*)[-*+]\s+\[( |x|X)\]\s+/;
const BULLET = /^(\s*)[-*+]\s+/;
const EMPHASIS = /\*\*|__|`/g;

interface PreviewLine {
	body: string;
	indent: number;
	kind: "blank" | "heading" | "text";
	marker: string | null;
}

const previewLine = (line: string): PreviewLine => {
	if (!line.trim()) {
		return { body: "", indent: 0, kind: "blank", marker: null };
	}
	if (HEADING.test(line)) {
		const body = line.replace(HEADING, "").replace(EMPHASIS, "");
		return { body, indent: 0, kind: "heading", marker: null };
	}
	const todo = TODO.exec(line);
	if (todo) {
		const body = line.replace(TODO, "").replace(EMPHASIS, "");
		const marker = todo[2] === " " ? "☐" : "☑";
		return { body, indent: todo[1]?.length ?? 0, kind: "text", marker };
	}
	const bullet = BULLET.exec(line);
	if (bullet) {
		const body = line.replace(BULLET, "").replace(EMPHASIS, "");
		return { body, indent: bullet[1]?.length ?? 0, kind: "text", marker: "•" };
	}
	return {
		body: line.replace(EMPHASIS, ""),
		indent: 0,
		kind: "text",
		marker: null,
	};
};

/** A light look at the Markdown while it streams: headings, lists and to-dos, no syntax. */
function Preview({ text }: { text: string }) {
	return (
		<div className="space-y-1 text-sm leading-relaxed">
			{text.split("\n").map((line, index) => {
				const key = `${index}:${line.length}`;
				const { body, indent, kind, marker } = previewLine(line);
				if (kind === "blank") {
					return <div className="h-1" key={key} />;
				}
				return (
					<div
						className={cn("flex gap-2", kind === "heading" && "font-medium")}
						key={key}
						style={{ paddingLeft: `${indent * 0.5}rem` }}
					>
						{marker ? (
							<span className="shrink-0 text-muted-foreground">{marker}</span>
						) : null}
						<span className="min-w-0 whitespace-pre-wrap break-words">
							{body}
						</span>
					</div>
				);
			})}
		</div>
	);
}

export interface AIPanelProps {
	/** Run this action at once instead of showing the prompt. */
	action: AIAction | null;
	ai: EditorAI;
	onClose: () => void;
	target: AITarget;
}

/** AI writing: pick or type what to do, watch the text come in, then put it in the page. */
export function AIPanel({ action, ai, onClose, target }: AIPanelProps) {
	const editor = useEditorRef();
	const [phase, setPhase] = useState<Phase>(action ? "writing" : "prompt");
	const [rounds, setRounds] = useState<Round[]>([]);
	const [reply, setReply] = useState("");
	const [error, setError] = useState<string | null>(null);
	const abort = useRef<AbortController | null>(null);
	const style = usePanelStyle(editor, target, `${phase}:${reply.length > 0}`);

	/** The latest request, for Try again. */
	const latest = useRef<{ history: Round[]; instruction: string } | null>(null);

	const run = useCallback(
		async (instruction: string, history: Round[]) => {
			abort.current?.abort();
			const controller = new AbortController();
			abort.current = controller;
			latest.current = { history, instruction };
			/** False once a newer run took over; this one's results are dropped. */
			const current = () => abort.current === controller;
			setPhase("writing");
			setReply("");
			setError(null);
			let text = "";
			let failure: string | null = null;
			try {
				text = await ai.stream(
					{
						history,
						instruction,
						page: target.page,
						selection: target.selection,
					},
					(piece) => {
						if (current()) {
							text += piece;
							setReply((old) => old + piece);
						}
					},
					controller.signal
				);
			} catch (caught) {
				failure = caught instanceof Error ? caught.message : String(caught);
			}
			if (!current()) {
				return;
			}
			const stopped = controller.signal.aborted;
			if (failure && !stopped) {
				setError(failure);
				setPhase("error");
				return;
			}
			setReply(text);
			if (text.trim()) {
				setRounds([...history, { instruction, reply: text }]);
				setPhase("done");
			} else if (stopped) {
				setPhase("prompt");
			} else {
				setError("The model sent back nothing.");
				setPhase("error");
			}
		},
		[ai, target]
	);

	useEffect(() => {
		if (action) {
			run(action.instruction, []);
		}
		return () => abort.current?.abort();
	}, [action, run]);

	const close = useCallback(() => {
		abort.current?.abort();
		onClose();
		focusEditor(editor);
	}, [editor, onClose]);

	const insert = (replace: boolean) => {
		const blocks = ai.toBlocks(cleanReply(reply));
		applyBlocks(editor, target, blocks, replace);
		onClose();
	};

	const retry = () => {
		if (latest.current) {
			run(latest.current.instruction, latest.current.history);
		}
	};

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				close();
			}
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [close]);

	const drawer = usePhoneDrawer<HTMLDivElement>(close);

	if (!style) {
		return null;
	}
	return createPortal(
		<div
			aria-label="AI writing"
			className="fade-in-0 slide-in-from-top-1 fixed z-50 flex animate-in flex-col overflow-hidden rounded-3xl bg-popover text-popover-foreground shadow-float duration-150"
			data-phone-drawer="pin panel"
			data-slot="ai-panel"
			ref={drawer}
			role="dialog"
			style={style}
		>
			<DrawerHandle />
			{phase === "prompt" ? (
				<PromptStep
					actions={target.mode === "edit" ? EDIT_ACTIONS : WRITE_ACTIONS}
					mode={target.mode}
					onRun={(instruction) => run(instruction, [])}
				/>
			) : (
				<ResultStep
					error={error}
					onClose={close}
					onInsert={insert}
					onRefine={(instruction) => run(instruction, rounds)}
					onRetry={retry}
					onStop={() => abort.current?.abort()}
					phase={phase}
					reply={reply}
					target={target}
				/>
			)}
		</div>,
		document.body
	);
}

function PromptStep({
	actions,
	mode,
	onRun,
}: {
	actions: readonly AIAction[];
	mode: AITarget["mode"];
	onRun: (instruction: string) => void;
}) {
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const listId = useId();
	const typed = query.trim();
	const matching = actions.filter((entry) => matchesQuery(query, entry));
	const options: { instruction: string; key: string; label: ReactNode }[] = [
		...(typed
			? [{ instruction: typed, key: "typed", label: <>Ask: {typed}</> }]
			: []),
		...matching.map((entry) => ({
			instruction: entry.instruction,
			key: entry.id,
			label: entry.label,
		})),
	];
	const activeIndex = Math.min(active, Math.max(options.length - 1, 0));
	const optionId = (index: number) => `${listId}-${index}`;
	return (
		<>
			<div className="flex items-center gap-2 px-4 pt-2.5 pb-1">
				<SparklesIcon className="size-4 shrink-0 text-muted-foreground" />
				<input
					aria-activedescendant={
						options.length > 0 ? optionId(activeIndex) : undefined
					}
					aria-controls={listId}
					aria-expanded
					aria-label="What should AI do"
					autoFocus
					className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
					}}
					onKeyDown={(event) => {
						if (event.key === "ArrowDown" || event.key === "ArrowUp") {
							event.preventDefault();
							const count = Math.max(options.length, 1);
							const step = event.key === "ArrowDown" ? 1 : -1;
							setActive((activeIndex + step + count) % count);
						} else if (
							event.key === "Enter" &&
							!event.nativeEvent.isComposing
						) {
							event.preventDefault();
							const option = options[activeIndex];
							if (option) {
								onRun(option.instruction);
							}
						}
					}}
					placeholder={
						mode === "edit"
							? "Tell AI how to change it"
							: "Tell AI what to write"
					}
					role="combobox"
					value={query}
				/>
			</div>
			<div
				aria-label="AI actions"
				className="overflow-y-auto overscroll-contain p-1.5"
				id={listId}
				role="listbox"
			>
				{options.map((option, index) => (
					// biome-ignore lint/a11y/useFocusableInteractive: focus stays in the combobox input; options are picked by aria-activedescendant
					// biome-ignore lint/a11y/useKeyWithClickEvents: keys go through the combobox input
					<div
						aria-selected={index === activeIndex}
						className={cn(
							"tap-h flex h-8 cursor-default select-none items-center rounded-2xl px-2.5 text-sm",
							index === activeIndex && "bg-accent text-accent-foreground"
						)}
						id={optionId(index)}
						key={option.key}
						onClick={() => onRun(option.instruction)}
						onMouseMove={() => setActive(index)}
						role="option"
					>
						<span className="truncate">{option.label}</span>
					</div>
				))}
			</div>
		</>
	);
}

function ResultStep({
	error,
	onClose,
	onInsert,
	onRefine,
	onRetry,
	onStop,
	phase,
	reply,
	target,
}: {
	error: string | null;
	onClose: () => void;
	onInsert: (replace: boolean) => void;
	onRefine: (instruction: string) => void;
	onRetry: () => void;
	onStop: () => void;
	phase: Exclude<Phase, "prompt">;
	reply: string;
	target: AITarget;
}) {
	const [change, setChange] = useState("");
	const scroller = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: follow the text as it streams in
	useEffect(() => {
		const box = scroller.current;
		if (box && phase === "writing") {
			box.scrollTop = box.scrollHeight;
		}
	}, [reply, phase]);
	const edit = target.mode === "edit";
	return (
		<>
			<div
				className="min-h-12 overflow-y-auto overscroll-contain px-4 py-3"
				ref={scroller}
			>
				{reply ? <Preview text={cleanReply(reply)} /> : null}
				{phase === "writing" && !reply ? (
					<p className="animate-pulse text-muted-foreground text-sm">
						Writing…
					</p>
				) : null}
				{phase === "error" ? (
					<p className="text-destructive text-sm" role="alert">
						{error}
					</p>
				) : null}
			</div>
			{phase === "writing" ? (
				<div className="flex justify-end px-2.5 pb-2.5">
					<Button className="tap-h" onClick={onStop} size="sm" variant="ghost">
						<SquareIcon className="fill-current" />
						Stop
					</Button>
				</div>
			) : (
				<div className="flex flex-col gap-2 px-2.5 pb-2.5">
					{phase === "done" ? (
						<form
							className="flex items-center gap-2 rounded-3xl bg-foreground/5 pr-1 pl-3"
							onSubmit={(event) => {
								event.preventDefault();
								if (change.trim()) {
									onRefine(change.trim());
									setChange("");
								}
							}}
						>
							<input
								aria-label="Ask for changes"
								autoFocus
								className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
								onChange={(event) => setChange(event.target.value)}
								placeholder="Ask for changes"
								value={change}
							/>
							<Button
								aria-label="Send"
								className="tap-around relative"
								disabled={!change.trim()}
								size="icon-xs"
								type="submit"
								variant="ghost"
							>
								<ArrowUpIcon />
							</Button>
						</form>
					) : null}
					<div className="flex flex-wrap items-center gap-1.5">
						{phase === "done" && edit ? (
							<Button
								className="tap-h"
								onClick={() => onInsert(true)}
								size="sm"
							>
								Replace selection
							</Button>
						) : null}
						{phase === "done" ? (
							<Button
								onClick={() => onInsert(false)}
								size="sm"
								variant={edit ? "outline" : "default"}
							>
								{target.replaceEmpty ? "Insert" : "Insert below"}
							</Button>
						) : null}
						<Button
							className="tap-h"
							onClick={onRetry}
							size="sm"
							variant="outline"
						>
							Try again
						</Button>
						<Button
							className="tap-h ml-auto"
							onClick={onClose}
							size="sm"
							variant="ghost"
						>
							Discard
						</Button>
					</div>
				</div>
			)}
		</>
	);
}

/** "Ask AI" next to selected text: above it with a mouse, below it on touch, where the system menu is not. */
export function AskAISelection({ onOpen }: { onOpen: () => void }) {
	const editor = useEditorRef();
	const selection = useEditorSelection();
	const readOnly = useEditorReadOnly();
	const pill = useRef<HTMLButtonElement>(null);
	/** Slate's focus context only exists inside the editable, so track focus from the DOM. */
	const [focused, setFocused] = useState(false);
	/** A mouse button is down: the selection is still being made. */
	const [dragging, setDragging] = useState(false);
	const [style, setStyle] = useState<CSSProperties | null>(null);
	const expanded = Boolean(selection && !editor.api.isCollapsed());
	const show = expanded && focused && !readOnly && !dragging;

	useEffect(() => {
		const check = () => {
			const active = document.activeElement;
			setFocused(
				active instanceof HTMLElement &&
					active.isContentEditable &&
					active === editor.api.toDOMNode(editor)
			);
		};
		check();
		document.addEventListener("focusin", check);
		document.addEventListener("focusout", check);
		return () => {
			document.removeEventListener("focusin", check);
			document.removeEventListener("focusout", check);
		};
	}, [editor]);

	useEffect(() => {
		const down = (event: PointerEvent) => {
			const onPill = pill.current?.contains(event.target as Node);
			if (event.pointerType === "mouse" && !onPill) {
				setDragging(true);
			}
		};
		const up = () => setDragging(false);
		document.addEventListener("pointerdown", down);
		document.addEventListener("pointerup", up);
		return () => {
			document.removeEventListener("pointerdown", down);
			document.removeEventListener("pointerup", up);
		};
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the selection moves
	useLayoutEffect(() => {
		if (!show) {
			setStyle(null);
			return;
		}
		const place = () => {
			const range = editor.selection
				? editor.api.toDOMRange(editor.selection)
				: undefined;
			const rect = range?.getBoundingClientRect();
			if (!rect) {
				setStyle(null);
				return;
			}
			const touch = window.matchMedia("(pointer: coarse)").matches;
			const left = Math.max(8, Math.min(rect.left, window.innerWidth - 120));
			setStyle(
				touch || rect.top < 48
					? { left, top: rect.bottom + GAP }
					: { left, top: rect.top - 36 - GAP }
			);
		};
		place();
		window.addEventListener("scroll", place, true);
		return () => window.removeEventListener("scroll", place, true);
	}, [show, selection, editor]);

	if (!(show && style)) {
		return null;
	}
	return createPortal(
		<button
			className="tap-h fade-in-0 fixed z-40 flex h-9 animate-in items-center gap-1.5 rounded-full bg-popover px-3 font-medium text-popover-foreground text-sm shadow-float duration-150 hover:bg-accent"
			data-slot="ask-ai-selection"
			onClick={onOpen}
			onMouseDown={(event) => event.preventDefault()}
			ref={pill}
			style={style}
			type="button"
		>
			<SparklesIcon className="size-4" />
			Ask AI
		</button>,
		document.body
	);
}
