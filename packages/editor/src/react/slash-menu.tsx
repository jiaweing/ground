"use client";

import { DrawerHandle } from "@ground/ui/components/drawer-handle";
import { usePhoneDrawer } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import type { CancelComboboxInputCause } from "@platejs/combobox";
import {
	useComboboxInput,
	useHTMLInputCursorState,
} from "@platejs/combobox/react";
import {
	ChevronRightIcon,
	Code2Icon,
	FileTextIcon,
	Heading1Icon,
	Heading2Icon,
	Heading3Icon,
	ImageIcon,
	LightbulbIcon,
	LinkIcon,
	ListIcon,
	ListOrderedIcon,
	type LucideIcon,
	MinusIcon,
	PaperclipIcon,
	QuoteIcon,
	SparklesIcon,
	SquareCheckIcon,
	TableIcon,
	TypeIcon,
} from "lucide-react";
import { KEYS, type PointRef } from "platejs";
import {
	type PlateEditor,
	PlateElement,
	type PlateElementProps,
	useEditorRef,
} from "platejs/react";
import {
	type CSSProperties,
	createContext,
	type ReactNode,
	use,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import {
	type BlockGroup,
	type BlockItem,
	type BlockKind,
	filterBlockItems,
	matchesQuery,
	shouldCloseSlashMenu,
} from "../lib/blocks";
import { focusEditor } from "./block-transforms";

export const BLOCK_ICONS: Record<BlockKind, LucideIcon> = {
	blockquote: QuoteIcon,
	callout: LightbulbIcon,
	code_block: Code2Icon,
	file: PaperclipIcon,
	h1: Heading1Icon,
	h2: Heading2Icon,
	h3: Heading3Icon,
	hr: MinusIcon,
	img: ImageIcon,
	ol: ListOrderedIcon,
	p: TypeIcon,
	page: FileTextIcon,
	page_link: LinkIcon,
	table: TableIcon,
	todo: SquareCheckIcon,
	toggle: ChevronRightIcon,
	ul: ListIcon,
};

/** An entry in the slash menu's AI group. */
export interface SlashAction {
	aliases: readonly string[];
	id: string;
	label: string;
}

/** What the slash menu offers and what picking an item does; set by the editor. */
export interface SlashMenuSource {
	/** AI actions, listed last; only when a chat model works. */
	actions?: readonly SlashAction[];
	items: readonly BlockItem[];
	run: (editor: PlateEditor, kind: BlockKind) => void;
	runAction?: (editor: PlateEditor, id: string) => void;
}

interface MenuEntry {
	icon: LucideIcon;
	key: string;
	label: string;
	pick: (editor: PlateEditor) => void;
	shortcut?: string;
}

export const SlashMenuContext = createContext<SlashMenuSource>({
	items: [],
	run: () => undefined,
});

const GAP = 4;
const MENU_WIDTH = 320;
const MENU_MAX_HEIGHT = 360;

/**
 * Fixed position for a popup under (or above) an anchor, kept on screen. On
 * phones the popup carries `data-phone-drawer`, and CSS pins it as a bottom
 * drawer instead.
 */
export function usePopupPosition(
	anchor: React.RefObject<HTMLElement | null>,
	maxHeight: number
): CSSProperties | null {
	const [style, setStyle] = useState<CSSProperties | null>(null);
	useLayoutEffect(() => {
		const place = () => {
			const rect = anchor.current?.getBoundingClientRect();
			if (!rect) {
				return;
			}
			const viewport = window.visualViewport;
			const height = viewport?.height ?? window.innerHeight;
			const width = window.innerWidth;
			const below = height - rect.bottom - GAP * 2;
			const above = rect.top - GAP * 2;
			const showAbove = below < Math.min(maxHeight, 200) && above > below;
			const room = Math.min(maxHeight, showAbove ? above : below);
			setStyle({
				left: Math.max(8, Math.min(rect.left, width - MENU_WIDTH - 8)),
				maxHeight: Math.max(room, 120),
				width: MENU_WIDTH,
				...(showAbove
					? { bottom: height - rect.top + GAP }
					: { top: rect.bottom + GAP }),
			});
		};
		place();
		// The anchor's ref attaches after this child's layout effect on first render.
		const frame = requestAnimationFrame(place);
		window.addEventListener("resize", place);
		window.addEventListener("scroll", place, true);
		window.visualViewport?.addEventListener("resize", place);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("resize", place);
			window.removeEventListener("scroll", place, true);
			window.visualViewport?.removeEventListener("resize", place);
		};
	}, [anchor, maxHeight]);
	return style;
}

const GROUP_ORDER: readonly BlockGroup[] = ["Basic", "Media", "Pages"];

/** The menu's groups for a query: blocks in catalog order, then AI actions. */
function menuGroups(
	query: string,
	source: SlashMenuSource
): { entries: MenuEntry[]; group: string }[] {
	const items = filterBlockItems(query, source.items);
	const blocks = GROUP_ORDER.map((group) => ({
		entries: items
			.filter((item) => item.group === group)
			.map(
				(item): MenuEntry => ({
					icon: BLOCK_ICONS[item.kind],
					key: item.kind,
					label: item.label,
					pick: (editor) => source.run(editor, item.kind),
					shortcut: item.shortcut,
				})
			),
		group: group as string,
	}));
	const actions = (source.actions ?? [])
		.filter((action) => matchesQuery(query, action))
		.map(
			(action): MenuEntry => ({
				icon: SparklesIcon,
				key: `ai-${action.id}`,
				label: action.label,
				pick: (editor) => source.runAction?.(editor, action.id),
			})
		);
	return [...blocks, { entries: actions, group: "AI" }].filter(
		(entry) => entry.entries.length > 0
	);
}

type Caret = readonly [start: number, end: number];

const caretOf = (input: HTMLInputElement): Caret => [
	input.selectionStart ?? input.value.length,
	input.selectionEnd ?? input.value.length,
];

const hasCaret = (input: HTMLInputElement): boolean => {
	const anchor = document.getSelection()?.anchorNode;
	return anchor === input || anchor === input.parentNode;
};

/**
 * The slash input can hold focus while the caret sits in the editor's own text
 * beside it: the editor puts it there when it draws. A key typed then goes
 * nowhere, and the input says its caret is at the start, so letters typed fast
 * would change places. This puts the caret back where it last was in the input;
 * it does nothing when the caret is already there.
 */
function keepCaretInInput(input: HTMLInputElement, [start, end]: Caret) {
	if (document.activeElement === input && !hasCaret(input)) {
		input.setSelectionRange(start, end);
	}
}

/** The `/` typed in a block: an inline input that filters the block list below it. */
export function SlashInputElement(props: PlateElementProps) {
	const { element } = props;
	const editor = useEditorRef();
	const source = use(SlashMenuContext);
	const inputRef = useRef<HTMLInputElement>(null);
	const anchorRef = useRef<HTMLSpanElement>(null);
	const insertPoint = useRef<PointRef | null>(null);
	/** Where the caret last was in the input. */
	const caret = useRef<Caret>([0, 0]);
	/** Set once the menu has closed, so the blur that follows does not close it again. */
	const closed = useRef<boolean>(false);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const listId = useId();

	useEffect(() => {
		const path = editor.api.findPath(element);
		const point = path ? editor.api.before(path) : undefined;
		if (!point) {
			return;
		}
		const ref = editor.api.pointRef(point);
		insertPoint.current = ref;
		return () => {
			ref.unref();
		};
	}, [editor, element]);

	const cursorState = useHTMLInputCursorState(inputRef);
	const {
		cancelInput,
		props: inputProps,
		removeInput,
	} = useComboboxInput({
		cursorState,
		onCancelInput: (cause: CancelComboboxInputCause) => {
			if (closed.current) {
				return;
			}
			closed.current = true;
			const point = insertPoint.current?.current;
			if (cause === "backspace" || !point) {
				return;
			}
			editor.tf.insertText(`/${query}`, { at: point });
			if (cause !== "blur" && cause !== "deselect") {
				const after = insertPoint.current?.current;
				if (after) {
					editor.tf.select(after);
				}
				focusEditor(editor);
			}
		},
		ref: inputRef,
	});

	const groups = useMemo(() => menuGroups(query, source), [query, source]);
	const ordered = groups.flatMap((entry) => entry.entries);
	const activeIndex = Math.min(active, Math.max(ordered.length - 1, 0));

	const choose = (entry: MenuEntry | undefined) => {
		if (!entry) {
			return;
		}
		closed.current = true;
		focusEditor(editor);
		removeInput(false);
		entry.pick(editor);
	};

	useEffect(() => {
		if (shouldCloseSlashMenu(query, ordered.length)) {
			cancelInput("manual", true);
		}
	}, [query, ordered.length, cancelInput]);

	const optionId = (index: number) => `${listId}-${index}`;

	return (
		<PlateElement {...props} as="span">
			<span
				className="relative inline-block whitespace-pre"
				contentEditable={false}
				ref={anchorRef}
			>
				/<span className="invisible">{query || "​"}</span>
				<input
					aria-activedescendant={
						ordered.length > 0 ? optionId(activeIndex) : undefined
					}
					aria-autocomplete="list"
					aria-controls={listId}
					aria-expanded
					aria-label="Insert a block"
					className="absolute inset-y-0 right-0 left-[0.5ch] w-[calc(100%-0.5ch)] min-w-px bg-transparent p-0 outline-none"
					onBlur={inputProps.onBlur}
					onChange={(event) => {
						caret.current = caretOf(event.target);
						setQuery(event.target.value);
						setActive(0);
					}}
					onKeyDown={(event) => {
						keepCaretInInput(event.currentTarget, caret.current);
						if (event.key === "ArrowDown" || event.key === "ArrowUp") {
							event.preventDefault();
							const step = event.key === "ArrowDown" ? 1 : -1;
							const count = Math.max(ordered.length, 1);
							setActive((activeIndex + step + count) % count);
							return;
						}
						if (event.key === "Enter" || event.key === "Tab") {
							event.preventDefault();
							choose(ordered[activeIndex]);
							return;
						}
						inputProps.onKeyDown(event);
					}}
					onSelect={(event) => {
						if (hasCaret(event.currentTarget)) {
							caret.current = caretOf(event.currentTarget);
						}
					}}
					ref={inputRef}
					role="combobox"
					value={query}
				/>
				{ordered.length > 0 ? (
					<MenuPopup
						anchor={anchorRef}
						onClose={() => cancelInput("manual", true)}
					>
						<div
							aria-label="Blocks"
							id={listId}
							onMouseDown={(event) => event.preventDefault()}
							role="listbox"
						>
							{groups.map(({ entries, group }) => (
								<div key={group} role="presentation">
									<div className="px-2 pt-2 pb-1 text-muted-foreground text-xs">
										{group}
									</div>
									{entries.map((entry) => {
										const index = ordered.indexOf(entry);
										return (
											<BlockOption
												active={index === activeIndex}
												entry={entry}
												id={optionId(index)}
												key={entry.key}
												onChoose={() => choose(entry)}
												onHover={() => setActive(index)}
											/>
										);
									})}
								</div>
							))}
						</div>
					</MenuPopup>
				) : null}
			</span>
			{props.children}
		</PlateElement>
	);
}

/** The block list: under the `/` on desktop, a bottom drawer above the keyboard on phones. */
function MenuPopup({
	anchor,
	children,
	onClose,
}: {
	anchor: React.RefObject<HTMLElement | null>;
	children: ReactNode;
	onClose: () => void;
}) {
	const style = usePopupPosition(anchor, MENU_MAX_HEIGHT);
	const drawer = usePhoneDrawer<HTMLDivElement>(onClose);
	if (!style) {
		return null;
	}
	return createPortal(
		<div
			className="fade-in-0 slide-in-from-top-1 fixed z-50 animate-in overflow-y-auto overscroll-contain rounded-3xl bg-popover p-1.5 text-popover-foreground shadow-float duration-150"
			data-phone-drawer="pin panel"
			data-slot="slash-menu"
			ref={drawer}
			style={style}
		>
			<DrawerHandle hidden />
			{children}
		</div>,
		document.body
	);
}

function BlockOption({
	active,
	entry,
	id,
	onChoose,
	onHover,
}: {
	active: boolean;
	entry: MenuEntry;
	id: string;
	onChoose: () => void;
	onHover: () => void;
}) {
	const Icon = entry.icon;
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (active) {
			ref.current?.scrollIntoView({ block: "nearest" });
		}
	}, [active]);
	return (
		// biome-ignore lint/a11y/useFocusableInteractive: focus stays in the combobox input; options are picked by aria-activedescendant
		// biome-ignore lint/a11y/useKeyWithClickEvents: keys go through the combobox input
		<div
			aria-selected={active}
			className={cn(
				"tap-h flex h-8 cursor-default select-none items-center gap-2.5 rounded-2xl px-2.5 text-sm",
				active && "bg-accent text-accent-foreground"
			)}
			id={id}
			onClick={onChoose}
			onMouseMove={onHover}
			ref={ref}
			role="option"
		>
			<span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-muted">
				<Icon className="size-3.5" />
			</span>
			<span className="flex-1 truncate">{entry.label}</span>
			{entry.shortcut ? (
				<span className="text-muted-foreground text-xs tracking-widest">
					{entry.shortcut}
				</span>
			) : null}
		</div>
	);
}

/** Opens the slash menu at the cursor, as if `/` had been typed. */
export const openSlashMenu = (editor: PlateEditor): void => {
	editor.tf.insertNodes({ children: [{ text: "" }], type: KEYS.slashInput });
};
