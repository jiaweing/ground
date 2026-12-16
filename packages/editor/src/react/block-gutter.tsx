"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import { DndPlugin, useDraggable, useDropLine } from "@platejs/dnd";
import {
	BlockSelectionPlugin,
	copySelectedBlocks,
} from "@platejs/selection/react";
import {
	ClipboardCopyIcon,
	CopyIcon,
	GripVerticalIcon,
	PlusIcon,
	RepeatIcon,
	Trash2Icon,
} from "lucide-react";
import { KEYS, type Path, PathApi, type TElement } from "platejs";
import {
	type PlateEditor,
	type PlateElementProps,
	type RenderNodeWrapper,
	usePluginOption,
} from "platejs/react";
import { type RefObject, use, useRef, useState } from "react";
import { BLOCK_ITEMS, type BlockKind } from "../lib/blocks";
import { duplicateBlock, focusEditor, setBlockKind } from "./block-transforms";
import { useCaretHere } from "./caret-block";
import { NearContext } from "./page-chunks";
import { BLOCK_ICONS, openSlashMenu } from "./slash-menu";

/** Height of a block's first line, so the gutter centres on it (docs/design/app-ui.md, Editor blocks). */
const FIRST_LINE: Record<string, string> = {
	h1: "h-[39px]",
	h2: "h-[31px]",
	h3: "h-[27px]",
	hr: "h-[17px]",
};

/** Blocks whose text a "Turn into" can keep. */
export const TEXT_TYPES = new Set<string>([
	KEYS.p,
	...KEYS.heading,
	KEYS.blockquote,
	KEYS.callout,
	KEYS.toggle,
	KEYS.codeBlock,
]);

export const TURN_INTO = BLOCK_ITEMS.filter((item) => item.turnInto);

/** The kind a block is now, to mark it in "Turn into". */
export const kindOf = (element: TElement): BlockKind | undefined => {
	const style = element[KEYS.listType];
	if (style === "todo") {
		return "todo";
	}
	if (style === "decimal") {
		return "ol";
	}
	if (style) {
		return "ul";
	}
	return TURN_INTO.find((item) => item.kind === element.type)?.kind;
};

/** Where a block menu opens: the drag handle, or the point of a right-click. */
export type BlockMenuAnchor =
	| React.RefObject<HTMLButtonElement | null>
	| { getBoundingClientRect: () => DOMRect };

/** A point for a menu opened with a right-click. */
export const pointAnchor = (x: number, y: number): BlockMenuAnchor => ({
	getBoundingClientRect: () => DOMRect.fromRect({ height: 0, width: 0, x, y }),
});

const selectedIds = (editor: PlateEditor): Set<string> =>
	editor.getOption(BlockSelectionPlugin, "selectedIds") ?? new Set();

/** The selected blocks in page order, as ids. */
const selectedInOrder = (editor: PlateEditor): string[] =>
	editor
		.getApi(BlockSelectionPlugin)
		.blockSelection.getNodes({ sort: true })
		.map(([node]) => node.id as string);

/** The blocks a menu on `element` acts on: the whole selection when it is part of it. */
const targetIds = (editor: PlateEditor, element: TElement): string[] => {
	const id = element.id as string;
	return selectedIds(editor).has(id) ? selectedInOrder(editor) : [id];
};

const pathOfId = (editor: PlateEditor, id: string): Path | undefined =>
	editor.api.node<TElement>({ at: [], match: { id } })?.[1];

/**
 * `+`: a new paragraph below the block at `path`, or the block itself when it
 * is an empty paragraph, with the slash menu open in it.
 */
export const addBlockBelow = (editor: PlateEditor, path: Path): void => {
	const element = editor.api.node<TElement>(path)?.[0];
	if (!element) {
		return;
	}
	if (element.type === KEYS.p && editor.api.isEmpty(element)) {
		editor.tf.select(editor.api.start(path) ?? path);
	} else {
		const at = PathApi.next(path);
		editor.tf.insertNodes(
			{ children: [{ text: "" }], type: KEYS.p },
			{ at, select: true }
		);
	}
	focusEditor(editor);
	openSlashMenu(editor);
};

/** Wraps top-level blocks with the hover gutter: `+` and the drag handle. */
export const BlockDraggable: RenderNodeWrapper = ({ editor, path }) => {
	if (editor.dom.readOnly || path.length !== 1) {
		return;
	}
	return (props) => <Block {...props} />;
};

/** The block's box. What you can do with it is there only near the window. */
function Block({ children, editor, element }: PlateElementProps) {
	const near = use(NearContext);
	const body = useRef<HTMLDivElement>(null);
	return (
		<div
			className="group/block relative has-[>[data-dragging]]:opacity-40"
			data-block-id={element.id as string}
		>
			<div data-block-body="" ref={body}>
				{children}
			</div>
			{near ? <Gutter body={body} editor={editor} element={element} /> : null}
		</div>
	);
}

function Gutter({
	body,
	editor,
	element,
}: {
	body: RefObject<HTMLDivElement | null>;
	editor: PlateEditor;
	element: TElement;
}) {
	const { handleRef, isDragging } = useDraggable({ element, nodeRef: body });
	const selected = usePluginOption(
		BlockSelectionPlugin,
		"isSelected",
		element.id as string
	);
	const [menuOpen, setMenuOpen] = useState(false);
	const handle = useRef<HTMLButtonElement | null>(null);
	/** A phone or tablet has no hover: the block with the caret shows one handle instead. */
	const touchHandle = useRef<HTMLButtonElement | null>(null);
	const [menuFrom, setMenuFrom] = useState<"gutter" | "touch">("gutter");
	const caretHere = useCaretHere(editor, element.id as string);
	const openMenu = (from: "gutter" | "touch") => {
		setMenuFrom(from);
		setMenuOpen(true);
	};

	const addBelow = () => {
		const path = editor.api.findPath(element);
		if (path) {
			addBlockBelow(editor, path);
		}
	};

	return (
		<>
			<div
				className={cn(
					"absolute top-0 -left-12 hidden w-12 items-center justify-end opacity-0 transition-opacity duration-100 group-hover/block:opacity-100 has-[[data-popup-open]]:opacity-100 md:pointer-fine:flex",
					FIRST_LINE[element.type] ?? "h-8"
				)}
				contentEditable={false}
				data-dragging={isDragging ? "" : undefined}
			>
				<GutterButton label="Add a block below" onClick={addBelow}>
					<PlusIcon />
				</GutterButton>
				<GutterButton
					draggable
					label="Drag to move, click for options"
					onClick={() => openMenu("gutter")}
					onContextMenu={(event) => {
						event.preventDefault();
						event.stopPropagation();
						openMenu("gutter");
					}}
					onMouseDown={() => {
						// Dragging one of several selected blocks moves them all.
						const ids = selectedIds(editor);
						if (ids.size > 1 && ids.has(element.id as string)) {
							editor.setOption(
								DndPlugin,
								"draggingId",
								selectedInOrder(editor)
							);
						}
					}}
					popupOpen={menuOpen && menuFrom === "gutter"}
					refs={(node) => {
						handle.current = node;
						handleRef(node);
					}}
				>
					<GripVerticalIcon />
				</GutterButton>
			</div>
			{caretHere || (menuOpen && menuFrom === "touch") ? (
				<div
					className={cn(
						// z-10: a to-do checkbox has a wider tap area that reaches over the handle.
						"absolute top-0 -left-5 z-10 flex w-5 items-center justify-center md:pointer-fine:hidden",
						FIRST_LINE[element.type] ?? "h-8"
					)}
					contentEditable={false}
				>
					<GutterButton
						label="Block options"
						onClick={() => openMenu("touch")}
						popupOpen={menuOpen && menuFrom === "touch"}
						refs={(node) => {
							touchHandle.current = node;
						}}
					>
						<GripVerticalIcon />
					</GutterButton>
				</div>
			) : null}
			{selected ? (
				<div
					className="pointer-events-none absolute inset-0 rounded-sm bg-selection"
					contentEditable={false}
				/>
			) : null}
			<DropLine />
			{menuOpen ? (
				<BlockMenu
					anchor={menuFrom === "touch" ? touchHandle : handle}
					editor={editor}
					element={element}
					onOpenChange={setMenuOpen}
				/>
			) : null}
		</>
	);
}

function GutterButton({
	children,
	draggable = false,
	label,
	onClick,
	onContextMenu,
	onMouseDown,
	popupOpen,
	refs,
}: {
	children: React.ReactNode;
	draggable?: boolean;
	label: string;
	onClick: () => void;
	onContextMenu?: (event: React.MouseEvent) => void;
	onMouseDown?: () => void;
	popupOpen?: boolean;
	refs?: (node: HTMLButtonElement | null) => void;
}) {
	return (
		<button
			aria-label={label}
			className="pointer-coarse:relative flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors duration-100 pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2.5 hover:bg-accent hover:text-foreground data-popup-open:bg-accent [&_svg]:size-4"
			data-popup-open={popupOpen ? "" : undefined}
			onClick={onClick}
			onContextMenu={onContextMenu}
			onMouseDown={(event) => {
				// Keep the editor's focus, but let the drag handle start a native drag.
				if (!draggable) {
					event.preventDefault();
				}
				onMouseDown?.();
			}}
			ref={refs}
			title={label}
			type="button"
		>
			{children}
		</button>
	);
}

function DropLine() {
	const { dropLine } = useDropLine();
	if (!dropLine) {
		return null;
	}
	return (
		<div
			className={cn(
				"pointer-events-none absolute inset-x-0 h-0.5 bg-drop-line",
				dropLine === "top" ? "-top-px" : "-bottom-px"
			)}
			contentEditable={false}
		/>
	);
}

/** Turn into, copy, duplicate and delete, for one block or every selected block. */
export function BlockMenu({
	anchor,
	editor,
	element,
	onOpenChange,
}: {
	anchor: BlockMenuAnchor;
	editor: PlateEditor;
	element: TElement;
	onOpenChange: (open: boolean) => void;
}) {
	const ids = targetIds(editor, element);
	const many = ids.length > 1;
	const current = many ? undefined : kindOf(element);
	const turnable = ids.every((id) => {
		const path = pathOfId(editor, id);
		const node = path ? editor.api.node<TElement>(path)?.[0] : undefined;
		return node ? TEXT_TYPES.has(node.type) : false;
	});
	const selection = editor.getApi(BlockSelectionPlugin).blockSelection;
	const run = (action: () => void) => {
		onOpenChange(false);
		action();
		if (!many) {
			focusEditor(editor);
		}
	};
	const select = () => {
		if (!many) {
			selection.set(ids);
		}
	};
	return (
		<DropdownMenu defaultOpen modal={false} onOpenChange={onOpenChange}>
			<DropdownMenuContent
				anchor={anchor}
				className="w-56"
				side="bottom"
				sideOffset={4}
			>
				{turnable ? (
					<DropdownMenuSub>
						<DropdownMenuSubTrigger>
							<RepeatIcon />
							Turn into
						</DropdownMenuSubTrigger>
						<DropdownMenuSubContent className="w-52">
							{TURN_INTO.map((item) => {
								const Icon = BLOCK_ICONS[item.kind];
								return (
									<DropdownMenuItem
										className={cn(item.kind === current && "font-medium")}
										key={item.kind}
										onClick={() =>
											run(() => {
												editor.tf.withoutNormalizing(() => {
													for (const id of ids) {
														const path = pathOfId(editor, id);
														if (path) {
															setBlockKind(editor, item.kind, path);
														}
													}
												});
											})
										}
									>
										<Icon />
										{item.label}
									</DropdownMenuItem>
								);
							})}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				) : null}
				<DropdownMenuItem
					onClick={() =>
						run(() => {
							select();
							copySelectedBlocks(editor);
							if (!many) {
								selection.clear();
							}
						})
					}
				>
					<ClipboardCopyIcon />
					Copy
					<DropdownMenuShortcut>Ctrl+C</DropdownMenuShortcut>
				</DropdownMenuItem>
				<DropdownMenuItem
					onClick={() =>
						run(() => {
							if (many) {
								editor
									.getTransforms(BlockSelectionPlugin)
									.blockSelection.duplicate();
								return;
							}
							const path = pathOfId(editor, ids[0] ?? "");
							if (path) {
								duplicateBlock(editor, path);
							}
						})
					}
				>
					<CopyIcon />
					Duplicate
					<DropdownMenuShortcut>Ctrl+D</DropdownMenuShortcut>
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					onClick={() =>
						run(() => {
							const paths = ids
								.map((id) => pathOfId(editor, id))
								.filter((path): path is Path => path !== undefined)
								.reverse();
							selection.clear();
							editor.tf.withoutNormalizing(() => {
								for (const path of paths) {
									editor.tf.removeNodes({ at: path });
								}
							});
							if (editor.children.length === 0) {
								editor.tf.insertNodes(
									{ children: [{ text: "" }], type: KEYS.p },
									{ at: [0] }
								);
							}
						})
					}
					variant="destructive"
				>
					<Trash2Icon />
					Delete
					<DropdownMenuShortcut>Del</DropdownMenuShortcut>
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
