"use client";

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
	QuoteIcon,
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
	shouldCloseSlashMenu,
} from "../lib/blocks";
import { focusEditor } from "./block-transforms";

export const BLOCK_ICONS: Record<BlockKind, LucideIcon> = {
	blockquote: QuoteIcon,
	callout: LightbulbIcon,
	code_block: Code2Icon,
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

/** What the slash menu offers and what picking an item does; set by the editor. */
export interface SlashMenuSource {
	items: readonly BlockItem[];
	run: (editor: PlateEditor, kind: BlockKind) => void;
}

export const SlashMenuContext = createContext<SlashMenuSource>({
	items: [],
	run: () => undefined,
});

const PHONE = 640;
const GAP = 4;
const MENU_WIDTH = 320;
const MENU_MAX_HEIGHT = 360;

/** Fixed position for a popup under (or above) an anchor, kept on screen. */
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
			const phone = width < PHONE;
			const below = height - rect.bottom - GAP * 2;
			const above = rect.top - GAP * 2;
			const cap = phone ? Math.min(maxHeight, height / 2) : maxHeight;
			const showAbove = below < Math.min(cap, 200) && above > below;
			const room = Math.min(cap, showAbove ? above : below);
			const left = phone
				? 8
				: Math.max(8, Math.min(rect.left, width - MENU_WIDTH - 8));
			setStyle({
				left,
				maxHeight: Math.max(room, 120),
				width: phone ? width - 16 : MENU_WIDTH,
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

/** The `/` typed in a block: an inline input that filters the block list below it. */
export function SlashInputElement(props: PlateElementProps) {
	const { element } = props;
	const editor = useEditorRef();
	const source = use(SlashMenuContext);
	const inputRef = useRef<HTMLInputElement>(null);
	const anchorRef = useRef<HTMLSpanElement>(null);
	const insertPoint = useRef<PointRef | null>(null);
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

	const items = useMemo(
		() => filterBlockItems(query, source.items),
		[query, source.items]
	);
	const groups = GROUP_ORDER.map((group) => ({
		group,
		items: items.filter((item) => item.group === group),
	})).filter((entry) => entry.items.length > 0);
	const ordered = groups.flatMap((entry) => entry.items);
	const activeIndex = Math.min(active, Math.max(ordered.length - 1, 0));

	const choose = (item: BlockItem | undefined) => {
		if (!item) {
			return;
		}
		closed.current = true;
		focusEditor(editor);
		removeInput(false);
		source.run(editor, item.kind);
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
						setQuery(event.target.value);
						setActive(0);
					}}
					onKeyDown={(event) => {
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
					ref={inputRef}
					role="combobox"
					value={query}
				/>
				{ordered.length > 0 ? (
					<MenuPopup anchor={anchorRef}>
						<div
							aria-label="Blocks"
							id={listId}
							onMouseDown={(event) => event.preventDefault()}
							role="listbox"
						>
							{groups.map(({ group, items: groupItems }) => (
								<div key={group} role="presentation">
									<div className="px-2 pt-2 pb-1 text-muted-foreground text-xs">
										{group}
									</div>
									{groupItems.map((item) => {
										const index = ordered.indexOf(item);
										return (
											<BlockOption
												active={index === activeIndex}
												id={optionId(index)}
												item={item}
												key={item.kind}
												onChoose={() => choose(item)}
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

function MenuPopup({
	anchor,
	children,
}: {
	anchor: React.RefObject<HTMLElement | null>;
	children: ReactNode;
}) {
	const style = usePopupPosition(anchor, MENU_MAX_HEIGHT);
	if (!style) {
		return null;
	}
	return createPortal(
		<div
			className="fade-in-0 slide-in-from-top-1 fixed z-50 animate-in overflow-y-auto overscroll-contain rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-150"
			data-slot="slash-menu"
			style={style}
		>
			{children}
		</div>,
		document.body
	);
}

function BlockOption({
	active,
	id,
	item,
	onChoose,
	onHover,
}: {
	active: boolean;
	id: string;
	item: BlockItem;
	onChoose: () => void;
	onHover: () => void;
}) {
	const Icon = BLOCK_ICONS[item.kind];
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
				"flex h-8 cursor-default select-none items-center gap-2 rounded-md px-2 text-sm",
				active && "bg-accent text-accent-foreground"
			)}
			id={id}
			onClick={onChoose}
			onMouseMove={onHover}
			ref={ref}
			role="option"
		>
			<span className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-muted">
				<Icon className="size-3.5" />
			</span>
			<span className="flex-1 truncate">{item.label}</span>
			{item.shortcut ? (
				<span className="text-muted-foreground text-xs tracking-widest">
					{item.shortcut}
				</span>
			) : null}
		</div>
	);
}

/** Opens the slash menu at the cursor, as if `/` had been typed. */
export const openSlashMenu = (editor: PlateEditor): void => {
	editor.tf.insertNodes({ children: [{ text: "" }], type: KEYS.slashInput });
};
