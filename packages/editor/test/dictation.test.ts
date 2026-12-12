import { describe, expect, test } from "bun:test";
import type { Path, TElement, Value } from "platejs";
import { createPlateEditor, type PlateEditor } from "platejs/react";
import { insertDictation, markCaret } from "../src/lib/dictation";
import { plugins } from "../src/react/ground-editor";

// Dictated words land where the caret was: "Dictation" in docs/design/app-ui.md.

const p = (text = "", extra: Record<string, unknown> = {}): TElement => ({
	children: [{ text }],
	type: "p",
	...extra,
});

const editorWith = (value: Value, caret?: { at: Path; offset: number }) => {
	const editor = createPlateEditor({ plugins, value });
	if (caret) {
		editor.tf.select({ offset: caret.offset, path: caret.at });
	}
	return editor;
};

const texts = (editor: PlateEditor) =>
	editor.children.map((node) => editor.api.string(node));

describe("insertDictation", () => {
	test("goes in at the caret, with a space after a word", () => {
		const editor = editorWith([p("Buy milk")], { at: [0, 0], offset: 8 });
		const mark = markCaret(editor);
		expect(insertDictation(editor, "and bread", mark)).toBe(true);
		expect(texts(editor)).toEqual(["Buy milk and bread"]);
	});

	test("no extra space after a space or at the start of a line", () => {
		const editor = editorWith([p("Buy "), p("")], { at: [0, 0], offset: 4 });
		insertDictation(editor, "milk", markCaret(editor));
		expect(texts(editor)).toEqual(["Buy milk", ""]);
		editor.tf.select({ offset: 0, path: [1, 0] });
		insertDictation(editor, "Call home", markCaret(editor));
		expect(texts(editor)).toEqual(["Buy milk", "Call home"]);
	});

	test("the mark follows edits made while recording", () => {
		const editor = editorWith([p("Second")], { at: [0, 0], offset: 6 });
		const mark = markCaret(editor);
		editor.tf.insertNodes(p("First"), { at: [0] });
		insertDictation(editor, "line", mark);
		expect(texts(editor)).toEqual(["First", "Second line"]);
	});

	test("without a caret, a new paragraph at the end", () => {
		const editor = editorWith([p("Notes")]);
		expect(markCaret(editor)).toBeNull();
		insertDictation(editor, "Spoken words");
		expect(texts(editor)).toEqual(["Notes", "Spoken words"]);
	});

	test("an empty last paragraph is filled instead", () => {
		const editor = editorWith([p("Notes"), p("")]);
		insertDictation(editor, "Spoken words");
		expect(texts(editor)).toEqual(["Notes", "Spoken words"]);
	});

	test("an empty last list item is not taken over", () => {
		const editor = editorWith([p("", { indent: 1, listStyleType: "disc" })]);
		insertDictation(editor, "Spoken words");
		expect(texts(editor)).toEqual(["", "Spoken words"]);
	});

	test("when the marked text is gone, the words go at the end", () => {
		const editor = editorWith([p("Keep"), p("Gone")], {
			at: [1, 0],
			offset: 4,
		});
		const mark = markCaret(editor);
		editor.tf.removeNodes({ at: [1] });
		insertDictation(editor, "Spoken words", mark);
		expect(texts(editor)).toEqual(["Keep", "Spoken words"]);
	});
});
