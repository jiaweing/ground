import {
	KEYS,
	type Path,
	PathApi,
	type SlateEditor,
	type TElement,
} from "platejs";
import { createPlatePlugin } from "platejs/react";

/**
 * "Leaving a block" (docs/design/app-ui.md): quote, callout and toggle hold
 * more than one line, so Enter on an empty last line leaves them, Backspace at
 * the start of the first line turns them back into a paragraph, and Markdown
 * shortcuts work inside them.
 *
 * Quote and callout are containers of paragraphs; a toggle is one line whose
 * content is the indented blocks after it (see @ground/markdown nodes).
 */

/** Blocks that hold other blocks. */
const CONTAINERS = new Set<string>([KEYS.blockquote, KEYS.callout]);

/** Props only a toggle has; dropped when it turns into a paragraph. */
const TOGGLE_PROPS = ["expanded", "variant"];

/** Blocks a typed code fence can turn into a code block. */
const FENCE_BLOCKS = new Set<string>([KEYS.p, KEYS.toggle]);

const FENCE = "```";

/** List markers that `toggleList` would switch off on an item of that style. */
const SAME_LIST: { marker: RegExp; style: string; checked?: boolean }[] = [
	{ checked: false, marker: /^\[\]$/, style: "todo" },
	{ checked: true, marker: /^\[x\]$/i, style: "todo" },
	{ marker: /^[-*]$/, style: "disc" },
	{ marker: /^\d+\.$/, style: "decimal" },
];

type Entry = [TElement, Path];

/** The block the cursor is in, when the selection is a caret. */
const caretBlock = (editor: SlateEditor): Entry | undefined => {
	if (!editor.selection || editor.api.isExpanded()) {
		return;
	}
	return editor.api.block<TElement>();
};

/** The quote or callout directly around a paragraph. */
const containerOf = (
	editor: SlateEditor,
	[node, path]: Entry
): Entry | undefined => {
	if (node.type !== KEYS.p || node[KEYS.listType] || path.length < 2) {
		return;
	}
	const parent = editor.api.parent<TElement>(path);
	return parent && CONTAINERS.has(parent[0].type) ? parent : undefined;
};

const toParagraph = (editor: SlateEditor, path: Path) => {
	editor.tf.unsetNodes(TOGGLE_PROPS, { at: path });
	editor.tf.setNodes({ type: KEYS.p }, { at: path });
};

/** Enter on an empty block; true when handled. */
const leaveOnEnter = (editor: SlateEditor, entry: Entry): boolean => {
	const [node, path] = entry;
	if (!editor.api.isEmpty(node)) {
		return false;
	}
	if (node.type === KEYS.toggle) {
		toParagraph(editor, path);
		return true;
	}
	const container = containerOf(editor, entry);
	if (!container) {
		return false;
	}
	const [box, boxPath] = container;
	const last = path.at(-1) === box.children.length - 1;
	if (!last) {
		return false;
	}
	if (box.children.length === 1) {
		editor.tf.unwrapNodes({ at: boxPath });
		return true;
	}
	const after = PathApi.next(boxPath);
	editor.tf.moveNodes({ at: path, to: after });
	editor.tf.select(editor.api.start(after) ?? after);
	return true;
};

/** Backspace at the start of a block; true when handled. */
const leaveOnBackspace = (editor: SlateEditor, entry: Entry): boolean => {
	const [node, path] = entry;
	if (!editor.api.isAt({ start: true })) {
		return false;
	}
	if (node.type === KEYS.toggle) {
		toParagraph(editor, path);
		return true;
	}
	const container = containerOf(editor, entry);
	if (!container || container[0].type !== KEYS.callout || path.at(-1) !== 0) {
		return false;
	}
	editor.tf.liftNodes({ at: path });
	return true;
};

/**
 * A code fence typed at the start of a paragraph or toggle line: the line
 * becomes an empty code block in the same place, keeping its indent (so it
 * stays inside a toggle). In a quote the code block leaves the quote, which
 * holds text only.
 */
const fenceToCodeBlock = (
	editor: SlateEditor,
	[node, path]: Entry,
	text: string
): boolean => {
	if (!FENCE_BLOCKS.has(node.type) || node[KEYS.listType]) {
		return false;
	}
	if (
		!editor.api.isAt({ end: true }) ||
		`${editor.api.string(path)}${text}` !== FENCE
	) {
		return false;
	}
	const parent = editor.api.parent<TElement>(path);
	const inQuote = parent?.[0].type === KEYS.blockquote;
	const indent = typeof node.indent === "number" ? node.indent : undefined;
	editor.tf.withoutNormalizing(() => {
		const ref = editor.api.pathRef(path);
		if (inQuote) {
			editor.tf.liftNodes({ at: path });
		}
		const at = ref.unref() ?? path;
		editor.tf.removeNodes({ at });
		editor.tf.insertNodes(
			{
				children: [{ children: [{ text: "" }], type: KEYS.codeLine }],
				type: KEYS.codeBlock,
				...(indent ? { indent } : {}),
			},
			{ at }
		);
		editor.tf.select(editor.api.start(at) ?? at);
	});
	return true;
};

/**
 * `[] `, `- ` or `1. ` typed at the start of an item that already has that
 * list style: Plate's list rules would switch the list off; keep it and drop
 * the marker instead.
 */
const keepSameList = (
	editor: SlateEditor,
	[node, path]: Entry,
	text: string
): boolean => {
	const style = node[KEYS.listType];
	if (text !== " " || typeof style !== "string") {
		return false;
	}
	const start = editor.api.start(path);
	const caret = editor.selection?.anchor;
	if (!(start && caret)) {
		return false;
	}
	const before = editor.api.string({ anchor: start, focus: caret });
	const rule = SAME_LIST.find(
		(item) => item.style === style && item.marker.test(before)
	);
	if (!rule) {
		return false;
	}
	editor.tf.delete({ at: { anchor: start, focus: caret } });
	if (rule.checked !== undefined) {
		editor.tf.setNodes({ [KEYS.listChecked]: rule.checked }, { at: path });
	}
	return true;
};

export const LeaveBlockPlugin = createPlatePlugin({
	key: "leaveBlock",
}).overrideEditor(
	({ editor, tf: { deleteBackward, insertBreak, insertText } }) => ({
		transforms: {
			deleteBackward(unit) {
				const entry = caretBlock(editor);
				if (entry && leaveOnBackspace(editor, entry)) {
					return;
				}
				deleteBackward(unit);
			},
			insertBreak() {
				const entry = caretBlock(editor);
				if (entry && leaveOnEnter(editor, entry)) {
					return;
				}
				insertBreak();
			},
			insertText(text, options) {
				const entry = options?.at ? undefined : caretBlock(editor);
				if (
					entry &&
					(fenceToCodeBlock(editor, entry, text) ||
						keepSameList(editor, entry, text))
				) {
					return;
				}
				insertText(text, options);
			},
		},
	})
);
