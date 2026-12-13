import { toggleCodeBlock } from "@platejs/code-block";
import { KEYS, type Path, PathApi, type TElement } from "platejs";
import type { PlateEditor } from "platejs/react";
import { type BlockKind, getBlockItem } from "../lib/blocks";

/** Keys that make a block a list item (Plate's indent list). */
const LIST_KEYS = [KEYS.listType, KEYS.listChecked, KEYS.listStart];

const LIST_STYLE: Partial<Record<BlockKind, string>> = {
	ol: "decimal",
	todo: "todo",
	ul: "disc",
};

const TEXT_TYPE: Partial<Record<BlockKind, string>> = {
	h1: "h1",
	h2: "h2",
	h3: "h3",
	p: KEYS.p,
	toggle: KEYS.toggle,
};

const emptyText = () => [{ text: "" }];
const paragraph = (): TElement => ({ children: emptyText(), type: KEYS.p });

const cell = (type: string): TElement => ({
	children: [paragraph()],
	type,
});

const table = (rows = 3, cols = 3): TElement => ({
	children: Array.from({ length: rows }, (_, row) => ({
		children: Array.from({ length: cols }, () =>
			cell(row === 0 ? KEYS.th : KEYS.td)
		),
		type: KEYS.tr,
	})),
	type: KEYS.table,
});

const CALLOUT_PROPS = { icon: "💡", variant: "note" };

const callout = (): TElement => ({
	children: [paragraph()],
	type: KEYS.callout,
	...CALLOUT_PROPS,
});

/** Blocks that hold paragraphs rather than text: quote and callout. */
const CONTAINER_TYPE: Partial<Record<BlockKind, string>> = {
	blockquote: KEYS.blockquote,
	callout: KEYS.callout,
};

const isContainer = (node: TElement): boolean =>
	node.type === KEYS.blockquote || node.type === KEYS.callout;

/** The block the cursor is in: the lowest element that holds text. */
const currentBlock = (editor: PlateEditor) => editor.api.block<TElement>();

const isEmptyBlock = (editor: PlateEditor, node: TElement): boolean =>
	editor.api.isEmpty(node);

const toCodeBlock = (editor: PlateEditor, node: TElement, path: Path) => {
	editor.tf.unsetNodes([...LIST_KEYS, KEYS.indent], { at: path });
	editor.tf.setNodes({ type: KEYS.p }, { at: path });
	editor.tf.select(editor.api.end(path) ?? path);
	if (node.type !== KEYS.codeBlock) {
		toggleCodeBlock(editor);
	}
};

const toList = (
	editor: PlateEditor,
	node: TElement,
	path: Path,
	kind: BlockKind,
	listStyle: string
) => {
	editor.tf.setNodes(
		{
			indent: typeof node.indent === "number" ? node.indent : 1,
			listStyleType: listStyle,
			type: KEYS.p,
			...(kind === "todo" ? { checked: false } : {}),
		},
		{ at: path }
	);
	if (kind !== "todo") {
		editor.tf.unsetNodes([KEYS.listChecked], { at: path });
	}
};

const toText = (
	editor: PlateEditor,
	node: TElement,
	path: Path,
	type: string
) => {
	if (node[KEYS.listType]) {
		editor.tf.unsetNodes([...LIST_KEYS, KEYS.indent], { at: path });
	}
	editor.tf.setNodes({ type }, { at: path });
};

/** Turns a quote into a callout or back, keeping its lines. */
const switchContainer = (
	editor: PlateEditor,
	node: TElement,
	path: Path,
	type: string
) => {
	if (node.type === type) {
		return;
	}
	if (type === KEYS.callout) {
		editor.tf.setNodes({ type, ...CALLOUT_PROPS }, { at: path });
	} else {
		editor.tf.unsetNodes(["icon", "variant", "title"], { at: path });
		editor.tf.setNodes({ type }, { at: path });
	}
};

/** Puts a text block in a new quote or callout, as its first line. */
const wrapIn = (
	editor: PlateEditor,
	node: TElement,
	path: Path,
	type: string
) => {
	editor.tf.unsetNodes([...LIST_KEYS, KEYS.indent], { at: path });
	if (node.type !== KEYS.p) {
		editor.tf.setNodes({ type: KEYS.p }, { at: path });
	}
	editor.tf.wrapNodes(
		{
			children: [],
			type,
			...(type === KEYS.callout ? CALLOUT_PROPS : {}),
		},
		{ at: path }
	);
};

/** Turns the block at `path` into another kind, keeping its text. */
export function setBlockKind(
	editor: PlateEditor,
	kind: BlockKind,
	path: Path
): void {
	const node = editor.api.node<TElement>(path)?.[0];
	if (!node) {
		return;
	}
	const listStyle = LIST_STYLE[kind];
	const type = TEXT_TYPE[kind];
	const containerType = CONTAINER_TYPE[kind];
	editor.tf.withoutNormalizing(() => {
		if (isContainer(node)) {
			// A quote or callout: switch between the two, or let its lines out
			// and turn the first one.
			if (containerType) {
				switchContainer(editor, node, path, containerType);
				return;
			}
			editor.tf.unwrapNodes({ at: path });
			setBlockKind(editor, kind, path);
			return;
		}
		if (kind === "code_block") {
			toCodeBlock(editor, node, path);
			return;
		}
		if (node.type === KEYS.codeBlock) {
			editor.tf.select(path);
			toggleCodeBlock(editor);
		}
		if (containerType) {
			wrapIn(editor, node, path, containerType);
		} else if (listStyle) {
			toList(editor, node, path, kind, listStyle);
		} else if (type) {
			toText(editor, node, path, type);
		}
	});
}

/** Inserts `node` where an empty block is, or after the current block, and puts the cursor in it. */
function placeBlock(
	editor: PlateEditor,
	node: TElement,
	[current, path]: [TElement, Path]
): void {
	const at = isEmptyBlock(editor, current) ? path : PathApi.next(path);
	editor.tf.withoutNormalizing(() => {
		if (isEmptyBlock(editor, current)) {
			editor.tf.removeNodes({ at: path });
		}
		editor.tf.insertNodes(node, { at });
	});
	editor.tf.select(editor.api.start(at) ?? at);
}

/** Places a subpage block for the page `title`, like a block from the slash menu. */
export function insertSubpage(editor: PlateEditor, title: string): void {
	const entry = currentBlock(editor);
	if (!entry) {
		return;
	}
	placeBlock(
		editor,
		{ children: emptyText(), type: "page", value: title },
		entry
	);
}

/** Puts a divider before an empty block, or after the current one, and keeps typing below it. */
function placeDivider(
	editor: PlateEditor,
	[current, path]: [TElement, Path]
): void {
	const divider: TElement = { children: emptyText(), type: KEYS.hr };
	if (isEmptyBlock(editor, current)) {
		editor.tf.insertNodes(divider, { at: path });
		editor.tf.select(editor.api.start(PathApi.next(path)) ?? path);
		return;
	}
	const after = PathApi.next(path);
	editor.tf.insertNodes([divider, paragraph()], { at: after });
	editor.tf.select(editor.api.start(PathApi.next(after)) ?? after);
}

/**
 * Applies a block kind from the slash menu or the `+` button: an empty block
 * becomes that kind; otherwise a new block of that kind goes below the
 * current one.
 */
export function insertBlockKind(editor: PlateEditor, kind: BlockKind): void {
	const entry = currentBlock(editor);
	if (!entry) {
		return;
	}
	const [node, path] = entry;
	if (kind === "hr") {
		placeDivider(editor, entry);
	} else if (kind === "table") {
		placeBlock(editor, table(), entry);
	} else if (kind === "callout") {
		placeBlock(editor, callout(), entry);
	} else if (getBlockItem(kind).turnInto) {
		if (isEmptyBlock(editor, node)) {
			setBlockKind(editor, kind, path);
		} else {
			const at = PathApi.next(path);
			const indent = typeof node.indent === "number" ? node.indent : undefined;
			editor.tf.insertNodes(
				{
					...paragraph(),
					...(indent && node[KEYS.listType] ? { indent } : {}),
				},
				{ at }
			);
			setBlockKind(editor, kind, at);
			editor.tf.select(editor.api.start(at) ?? at);
		}
	}
	focusEditor(editor);
}

/**
 * Focuses the editor now. Slate's own focus waits for pending operations, so
 * keys typed right after a menu pick would land outside the editor.
 */
export function focusEditor(editor: PlateEditor): void {
	editor.api.toDOMNode(editor)?.focus({ preventScroll: true });
	editor.tf.focus();
}

/** Copies the block at `path` right below it. */
export function duplicateBlock(editor: PlateEditor, path: Path): void {
	const node = editor.api.node<TElement>(path)?.[0];
	if (!node) {
		return;
	}
	const { id: _id, ...copy } = structuredClone(node);
	editor.tf.insertNodes(copy as TElement, { at: PathApi.next(path) });
}

/** Removes the block at `path`, leaving one empty paragraph if it was the last. */
export function deleteBlock(editor: PlateEditor, path: Path): void {
	editor.tf.removeNodes({ at: path });
	if (editor.children.length === 0) {
		editor.tf.insertNodes(paragraph(), { at: [0] });
	}
}
