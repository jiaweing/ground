"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import { useDraggable, useDropLine } from "@platejs/dnd";
import {
	CopyIcon,
	GripVerticalIcon,
	PlusIcon,
	RepeatIcon,
	Trash2Icon,
} from "lucide-react";
import { KEYS, PathApi, type TElement } from "platejs";
import type {
	PlateEditor,
	PlateElementProps,
	RenderNodeWrapper,
} from "platejs/react";
import { useRef, useState } from "react";
import { BLOCK_ITEMS, type BlockKind } from "../lib/blocks";
import {
	deleteBlock,
	duplicateBlock,
	focusEditor,
	setBlockKind,
} from "./block-transforms";
import { BLOCK_ICONS, openSlashMenu } from "./slash-menu";

/** Height of a block's first line, so the gutter centres on it (docs/design/app-ui.md, Editor blocks). */
const FIRST_LINE: Record<string, string> = {
	h1: "h-[39px]",
	h2: "h-[31px]",
	h3: "h-[27px]",
	hr: "h-[17px]",
};

/** Blocks whose text a "Turn into" can keep. */
const TEXT_TYPES = new Set<string>([
	KEYS.p,
	...KEYS.heading,
	KEYS.blockquote,
	KEYS.callout,
	KEYS.toggle,
	KEYS.codeBlock,
]);

const TURN_INTO = BLOCK_ITEMS.filter((item) => item.turnInto);

/** The kind a block is now, to mark it in "Turn into". */
const kindOf = (element: TElement): BlockKind | undefined => {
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

/** Wraps top-level blocks with the hover gutter: `+` and the drag handle. */
export const BlockDraggable: RenderNodeWrapper = ({ editor, path }) => {
	if (editor.dom.readOnly || path.length !== 1) {
		return;
	}
	return (props) => <Draggable {...props} />;
};

function Draggable(props: PlateElementProps) {
	const { children, editor, element } = props;
	const { handleRef, isDragging, nodeRef } = useDraggable({ element });
	const [menuOpen, setMenuOpen] = useState(false);
	const handle = useRef<HTMLButtonElement | null>(null);

	const addBelow = () => {
		const path = editor.api.findPath(element);
		if (!path) {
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

	return (
		<div
			className={cn("group/block relative", isDragging && "opacity-40")}
			data-block-id={element.id as string}
		>
			<div
				className={cn(
					"absolute top-0 -left-12 hidden w-12 items-center justify-end opacity-0 transition-opacity duration-100 group-hover/block:opacity-100 has-[[data-popup-open]]:opacity-100 md:flex",
					FIRST_LINE[element.type] ?? "h-8"
				)}
				contentEditable={false}
			>
				<GutterButton label="Add a block below" onClick={addBelow}>
					<PlusIcon />
				</GutterButton>
				<GutterButton
					draggable
					label="Drag to move, click for options"
					onClick={() => setMenuOpen(true)}
					popupOpen={menuOpen}
					refs={(node) => {
						handle.current = node;
						handleRef(node);
					}}
				>
					<GripVerticalIcon />
				</GutterButton>
			</div>
			<div ref={nodeRef}>
				{children}
				<DropLine />
			</div>
			{menuOpen ? (
				<BlockMenu
					anchor={handle}
					editor={editor}
					element={element}
					onOpenChange={setMenuOpen}
				/>
			) : null}
		</div>
	);
}

function GutterButton({
	children,
	draggable = false,
	label,
	onClick,
	popupOpen,
	refs,
}: {
	children: React.ReactNode;
	draggable?: boolean;
	label: string;
	onClick: () => void;
	popupOpen?: boolean;
	refs?: (node: HTMLButtonElement | null) => void;
}) {
	return (
		<button
			aria-label={label}
			className="flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors duration-100 hover:bg-accent hover:text-foreground data-popup-open:bg-accent [&_svg]:size-4"
			data-popup-open={popupOpen ? "" : undefined}
			onClick={onClick}
			onMouseDown={(event) => {
				// Keep the editor's focus, but let the drag handle start a native drag.
				if (!draggable) {
					event.preventDefault();
				}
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

function BlockMenu({
	anchor,
	editor,
	element,
	onOpenChange,
}: {
	anchor: React.RefObject<HTMLButtonElement | null>;
	editor: PlateEditor;
	element: TElement;
	onOpenChange: (open: boolean) => void;
}) {
	const pathOf = () => editor.api.findPath(element);
	const current = kindOf(element);
	const run = (action: () => void) => {
		onOpenChange(false);
		action();
		focusEditor(editor);
	};
	return (
		<DropdownMenu defaultOpen modal={false} onOpenChange={onOpenChange}>
			<DropdownMenuContent
				anchor={anchor}
				className="w-56"
				side="bottom"
				sideOffset={4}
			>
				{TEXT_TYPES.has(element.type) ? (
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
												const path = pathOf();
												if (path) {
													setBlockKind(editor, item.kind, path);
												}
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
							const path = pathOf();
							if (path) {
								duplicateBlock(editor, path);
							}
						})
					}
				>
					<CopyIcon />
					Duplicate
				</DropdownMenuItem>
				<DropdownMenuItem
					onClick={() =>
						run(() => {
							const path = pathOf();
							if (path) {
								deleteBlock(editor, path);
							}
						})
					}
					variant="destructive"
				>
					<Trash2Icon />
					Delete
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
