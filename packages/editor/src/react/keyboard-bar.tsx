"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import {
	IndentDecreaseIcon,
	IndentIncreaseIcon,
	KeyboardOffIcon,
	PlusIcon,
	Redo2Icon,
	RepeatIcon,
	Undo2Icon,
} from "lucide-react";
import type { TElement } from "platejs";
import {
	type PlateEditor,
	useEditorRef,
	useEditorSelector,
} from "platejs/react";
import {
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import type { BlockKind } from "../lib/blocks";
import { addBlockBelow, kindOf, TEXT_TYPES, TURN_INTO } from "./block-gutter";
import { focusEditor, setBlockKind } from "./block-transforms";
import { BLOCK_ICONS } from "./slash-menu";

/** Room kept between the caret and the top of the bar. */
const CARET_ROOM = 12;

const COARSE = "(pointer: coarse)";

/** Whether the main pointer is a finger. */
function useCoarsePointer(): boolean {
	return useSyncExternalStore(
		(change) => {
			const list = window.matchMedia(COARSE);
			list.addEventListener("change", change);
			return () => list.removeEventListener("change", change);
		},
		() => window.matchMedia(COARSE).matches,
		() => false
	);
}

/** Whether the focus is in the page's text. */
function useEditorFocused(editor: PlateEditor): boolean {
	const [focused, setFocused] = useState(false);
	useEffect(() => {
		let frame = 0;
		const check = () => {
			cancelAnimationFrame(frame);
			// On focusout the next element has no focus yet; look a frame later.
			frame = requestAnimationFrame(() => {
				const root = editor.api.toDOMNode(editor);
				setFocused(Boolean(root?.contains(document.activeElement)));
			});
		};
		check();
		document.addEventListener("focusin", check);
		document.addEventListener("focusout", check);
		return () => {
			cancelAnimationFrame(frame);
			document.removeEventListener("focusin", check);
			document.removeEventListener("focusout", check);
		};
	}, [editor]);
	return focused;
}

/** How far the on-screen keyboard reaches up from the bottom of the window. */
export const keyboardInset = (
	innerHeight: number,
	viewport: { height: number; offsetTop: number }
): number =>
	Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));

function useKeyboardInset(active: boolean, onChange: () => void): number {
	const [inset, setInset] = useState(0);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!(active && viewport)) {
			return;
		}
		const place = () => {
			setInset(keyboardInset(window.innerHeight, viewport));
			onChange();
		};
		place();
		viewport.addEventListener("resize", place);
		viewport.addEventListener("scroll", place);
		return () => {
			viewport.removeEventListener("resize", place);
			viewport.removeEventListener("scroll", place);
		};
	}, [active, onChange]);
	return inset;
}

/** The nearest ancestor that scrolls up and down, or null for the window. */
const scrollParent = (node: HTMLElement | null): HTMLElement | null => {
	for (let at = node?.parentElement; at; at = at.parentElement) {
		const { overflowY } = getComputedStyle(at);
		if (
			(overflowY === "auto" || overflowY === "scroll") &&
			at.scrollHeight > at.clientHeight
		) {
			return at;
		}
	}
	return null;
};

/** Scrolls the page so the caret sits above the bar, not under it. */
const keepCaretAbove = (editor: PlateEditor, bar: HTMLElement | null) => {
	const selection = window.getSelection();
	if (!(bar && selection) || selection.rangeCount === 0) {
		return;
	}
	const range = selection.getRangeAt(0);
	const rect =
		range.getClientRects()[0] ??
		range.startContainer.parentElement?.getBoundingClientRect();
	if (!rect) {
		return;
	}
	const over = rect.bottom + CARET_ROOM - bar.getBoundingClientRect().top;
	if (over <= 0) {
		return;
	}
	const parent = scrollParent(editor.api.toDOMNode(editor) ?? null);
	if (parent) {
		parent.scrollBy({ top: over });
	} else {
		window.scrollBy({ top: over });
	}
};

/**
 * The phone's editing bar (docs/design/app-ui.md, Phone): it sits on top of
 * the keyboard while the page's text has the focus and gives the keys a phone
 * lacks: `+` for the slash menu, Turn into, to-do, Tab and Shift+Tab, undo,
 * redo and a key that puts the keyboard away.
 */
export function KeyboardBar() {
	const editor = useEditorRef();
	const coarse = useCoarsePointer();
	const focused = useEditorFocused(editor);
	const [turnOpen, setTurnOpen] = useState(false);
	const shown = coarse && (focused || turnOpen);
	const bar = useRef<HTMLDivElement | null>(null);
	const turnButton = useRef<HTMLButtonElement | null>(null);
	const keepCaret = useCallback(() => {
		requestAnimationFrame(() => keepCaretAbove(editor, bar.current));
	}, [editor]);
	const inset = useKeyboardInset(shown, keepCaret);
	useEffect(() => {
		if (!shown) {
			return;
		}
		document.addEventListener("selectionchange", keepCaret);
		return () => document.removeEventListener("selectionchange", keepCaret);
	}, [shown, keepCaret]);
	const index = useEditorSelector(
		(current) => current.selection?.focus.path[0],
		[]
	);
	const block = useEditorSelector(
		(current) =>
			index === undefined ? undefined : (current.children[index] as TElement),
		[index]
	);
	const canUndo = useEditorSelector(
		(current) => current.history.undos.length > 0,
		[]
	);
	const canRedo = useEditorSelector(
		(current) => current.history.redos.length > 0,
		[]
	);
	if (!shown) {
		return null;
	}
	const turnable = block ? TEXT_TYPES.has(block.type) : false;
	const kind = block ? kindOf(block) : undefined;
	const turn = (next: BlockKind) => {
		if (index !== undefined) {
			setBlockKind(editor, next, [index]);
			focusEditor(editor);
		}
	};
	const TodoIcon = BLOCK_ICONS.todo;
	return (
		<div
			aria-label="Editing"
			className="fixed inset-x-0 z-40 border-border border-t bg-popover/95 text-popover-foreground backdrop-blur-md"
			ref={bar}
			role="toolbar"
			style={{
				bottom: inset,
				paddingBottom: inset > 0 ? 0 : "env(safe-area-inset-bottom)",
			}}
		>
			<div className="flex h-11 items-center gap-0.5 overflow-x-auto px-1">
				<BarButton
					label="Add a block"
					onPress={() => {
						if (index !== undefined) {
							addBlockBelow(editor, [index]);
						}
					}}
				>
					<PlusIcon />
				</BarButton>
				{turnable ? (
					<>
						<BarButton
							buttonRef={turnButton}
							label="Turn into"
							onPress={() => setTurnOpen(true)}
							pressed={turnOpen}
						>
							<RepeatIcon />
						</BarButton>
						<BarButton
							label="To-do"
							onPress={() => turn(kind === "todo" ? "p" : "todo")}
							pressed={kind === "todo"}
						>
							<TodoIcon />
						</BarButton>
					</>
				) : null}
				<BarButton
					label="Outdent"
					onPress={() => editor.tf.tab({ reverse: true })}
				>
					<IndentDecreaseIcon />
				</BarButton>
				<BarButton
					label="Indent"
					onPress={() => editor.tf.tab({ reverse: false })}
				>
					<IndentIncreaseIcon />
				</BarButton>
				<BarButton
					disabled={!canUndo}
					label="Undo"
					onPress={() => editor.tf.undo()}
				>
					<Undo2Icon />
				</BarButton>
				<BarButton
					disabled={!canRedo}
					label="Redo"
					onPress={() => editor.tf.redo()}
				>
					<Redo2Icon />
				</BarButton>
				<div className="flex-1" />
				<BarButton label="Hide keyboard" onPress={() => editor.tf.blur()}>
					<KeyboardOffIcon />
				</BarButton>
			</div>
			{turnOpen ? (
				<TurnIntoMenu
					anchor={turnButton}
					current={kind}
					onClose={() => setTurnOpen(false)}
					onPick={turn}
				/>
			) : null}
		</div>
	);
}

function TurnIntoMenu({
	anchor,
	current,
	onClose,
	onPick,
}: {
	anchor: RefObject<HTMLButtonElement | null>;
	current: BlockKind | undefined;
	onClose: () => void;
	onPick: (kind: BlockKind) => void;
}) {
	return (
		<DropdownMenu
			defaultOpen
			modal={false}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
		>
			<DropdownMenuContent
				anchor={anchor}
				className="max-h-[50vh] w-56"
				side="top"
				sideOffset={6}
			>
				{TURN_INTO.map((item) => {
					const Icon = BLOCK_ICONS[item.kind];
					return (
						<DropdownMenuItem
							className={cn(item.kind === current && "font-medium")}
							key={item.kind}
							onClick={() => {
								onClose();
								onPick(item.kind);
							}}
						>
							<Icon />
							{item.label}
						</DropdownMenuItem>
					);
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function BarButton({
	buttonRef,
	children,
	disabled = false,
	label,
	onPress,
	pressed,
}: {
	buttonRef?: RefObject<HTMLButtonElement | null>;
	children: ReactNode;
	disabled?: boolean;
	label: string;
	onPress: () => void;
	pressed?: boolean;
}) {
	return (
		<button
			aria-label={label}
			aria-pressed={pressed}
			className={cn(
				"flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors duration-100 active:bg-accent disabled:opacity-40 [&_svg]:size-5",
				pressed && "bg-accent text-foreground"
			)}
			disabled={disabled}
			onClick={onPress}
			// Keep the focus, and so the keyboard, in the page.
			onMouseDown={(event) => event.preventDefault()}
			onPointerDown={(event) => event.preventDefault()}
			ref={buttonRef}
			title={label}
			type="button"
		>
			{children}
		</button>
	);
}
