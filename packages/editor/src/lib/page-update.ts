import { type ChangedRun, changedRuns } from "@ground/core/text/merge";
import type { Point, SlateEditor, TElement, Value } from "platejs";
import { type DictationHandle, dictationHandle } from "./dictation";

/** What the app does with an open page from outside the editor. */
export interface PageHandle extends DictationHandle {
	/**
	 * Brings in what another device or app changed in the page's file: `before` is the
	 * file as the editor has it, `after` as it is now. Only the blocks that changed are
	 * replaced, so the caret and the scroll position stay. Returns the editor's blocks.
	 */
	update: (before: Value, after: Value) => Value;
}

/** A block as text, without the ids the editor gives its blocks. */
const keyOf = (block: TElement): string =>
	JSON.stringify(block, (key, value) => (key === "id" ? undefined : value));

/** Where the block at `index` is once the runs are replaced; null when it is gone. */
const indexAfter = (runs: ChangedRun[], index: number): number | null => {
	let shift = 0;
	for (const { added, from, removed, to } of runs) {
		if (index < from) {
			break;
		}
		if (index < from + removed) {
			return added > 0 ? to + Math.min(index - from, added - 1) : null;
		}
		shift += added - removed;
	}
	return index + shift;
};

/** The same place in a text that changed before or after it. */
const offsetAfter = (before: string, after: string, offset: number): number => {
	let same = 0;
	while (same < offset && before[same] === after[same]) {
		same += 1;
	}
	return same === offset
		? Math.min(offset, after.length)
		: Math.max(same, after.length - (before.length - offset));
};

const textAt = (editor: SlateEditor, { path }: Point): string =>
	editor.api.string(path);

/** Puts a caret end back into a block that was replaced. */
const pointAfter = (
	editor: SlateEditor,
	point: Point,
	index: number,
	before: string
): Point | undefined => {
	const path = [index, ...point.path.slice(1)];
	const text = editor.api.node(path)?.[0];
	if (!(text && "text" in text)) {
		return editor.api.end([index]);
	}
	const offset = offsetAfter(before, String(text.text), point.offset);
	return { offset, path };
};

export const updateBlocks = (
	editor: SlateEditor,
	before: Value,
	after: Value
): Value => {
	// The editor's own form of a block can differ from the file's, so the two
	// files are compared where their blocks are the editor's blocks.
	const now =
		before.length === editor.children.length ? before : editor.children;
	const runs = changedRuns(now.map(keyOf), after.map(keyOf));
	if (runs.length === 0) {
		return editor.children;
	}
	const { selection } = editor;
	const ends = selection
		? [selection.anchor, selection.focus].map((point) => ({
				index: indexAfter(runs, point.path[0] ?? 0),
				point,
				text: textAt(editor, point),
			}))
		: [];
	editor.tf.withoutSaving(() => {
		editor.tf.withoutNormalizing(() => {
			for (const { added, from, removed, to } of [...runs].reverse()) {
				for (let count = 0; count < removed; count += 1) {
					editor.tf.removeNodes({ at: [from] });
				}
				if (added > 0) {
					editor.tf.insertNodes(structuredClone(after.slice(to, to + added)), {
						at: [from],
					});
				}
			}
		});
	});
	// Undo steps name places in the page as it was.
	editor.history = { redos: [], undos: [] };
	const [anchor, focus] = ends.map(({ index, point, text }) =>
		index === null ? undefined : pointAfter(editor, point, index, text)
	);
	if (anchor && focus) {
		editor.tf.select({ anchor, focus });
	}
	return editor.children;
};

/** The handle the app keeps for one editor. */
export const pageHandle = (editor: SlateEditor): PageHandle => ({
	...dictationHandle(editor),
	update: (before, after) => updateBlocks(editor, before, after),
});
