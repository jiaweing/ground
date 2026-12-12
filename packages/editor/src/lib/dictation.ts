import { KEYS, type PointRef, type SlateEditor, type TElement } from "platejs";

/**
 * Dictation in the page editor (docs/design/app-ui.md, Dictation): the app
 * marks where the caret is when recording starts and puts the words there once
 * they are written down, even if the page changed in between.
 */
export interface DictationHandle {
	/** Puts `text` at `mark`, or at the end of the page without one. False when it could not. */
	insert: (text: string, mark?: DictationMark | null) => boolean;
	/** Remembers where the caret is now; null when the editor has no caret. */
	mark: () => DictationMark | null;
}

/** A spot in the page that moves along as the page is edited. */
export interface DictationMark {
	ref: PointRef;
}

/** Remembers the caret, or null when the editor never had one. */
export const markCaret = (editor: SlateEditor): DictationMark | null => {
	const { selection } = editor;
	if (!selection) {
		return null;
	}
	const point = editor.api.end(selection);
	return point ? { ref: editor.api.pointRef(point) } : null;
};

const SPACE = /\s$/;

/** Adds `text` as a new paragraph at the end, or into an empty last paragraph. */
const appendParagraph = (editor: SlateEditor, text: string) => {
	const last = editor.children.at(-1) as TElement | undefined;
	const index = editor.children.length - 1;
	if (
		last &&
		last.type === KEYS.p &&
		!last[KEYS.listType] &&
		editor.api.isEmpty(last)
	) {
		editor.tf.insertText(text, { at: editor.api.start([index]) });
		return;
	}
	editor.tf.insertNodes(
		{ children: [{ text }], type: KEYS.p },
		{ at: [editor.children.length] }
	);
};

/**
 * Puts dictated `text` at `mark`, with a space before it when it follows a
 * word. Without a mark, or when the marked text is gone, it becomes a new
 * paragraph at the end of the page.
 */
export const insertDictation = (
	editor: SlateEditor,
	text: string,
	mark?: DictationMark | null
): boolean => {
	const point = mark?.ref.unref() ?? null;
	try {
		if (point && editor.api.node(point.path)) {
			const before = editor.api.before(point);
			const previous =
				before && before.path.join() === point.path.join()
					? editor.api.string({ anchor: before, focus: point })
					: "";
			const spaced = previous && !SPACE.test(previous) ? ` ${text}` : text;
			editor.tf.insertText(spaced, { at: point });
			return true;
		}
		appendParagraph(editor, text);
		return true;
	} catch {
		return false;
	}
};

/** The handle the app keeps for one editor. */
export const dictationHandle = (editor: SlateEditor): DictationHandle => ({
	insert: (text, mark) => insertDictation(editor, text, mark),
	mark: () => markCaret(editor),
});
