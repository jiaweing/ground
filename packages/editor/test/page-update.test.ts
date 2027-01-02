import { describe, expect, test } from "bun:test";
import type { Path, TElement, Value } from "platejs";
import { createPlateEditor, type PlateEditor } from "platejs/react";
import { updateBlocks } from "../src/lib/page-update";
import { plugins } from "../src/react/ground-editor";

// What another device writes to the open page's file shows without a jump.

const p = (text = ""): TElement => ({ children: [{ text }], type: "p" });

const editorWith = (value: Value, caret?: { at: Path; offset: number }) => {
	const editor = createPlateEditor({ plugins, value: structuredClone(value) });
	if (caret) {
		editor.tf.select({ offset: caret.offset, path: caret.at });
	}
	return editor;
};

const texts = (editor: PlateEditor) =>
	editor.children.map((node) => editor.api.string(node));

const BEFORE = [p("One"), p("Two"), p("Three")];

describe("updateBlocks", () => {
	test("replaces only the blocks that changed", () => {
		const editor = editorWith(BEFORE);
		const [first, , third] = editor.children;
		const after = updateBlocks(editor, BEFORE, [
			p("One"),
			p("Two more"),
			p("Three"),
		]);
		expect(texts(editor)).toEqual(["One", "Two more", "Three"]);
		expect(after).toBe(editor.children);
		expect(editor.children[0]).toBe(first as TElement);
		expect(editor.children[2]).toBe(third as TElement);
	});

	test("the caret moves along with its block", () => {
		const editor = editorWith(BEFORE, { at: [2, 0], offset: 2 });
		updateBlocks(editor, BEFORE, [p("Zero"), ...BEFORE, p("Four")]);
		expect(texts(editor)).toEqual(["Zero", "One", "Two", "Three", "Four"]);
		expect(editor.selection?.focus).toEqual({ offset: 2, path: [3, 0] });
	});

	test("the caret stays after the same words in a block that changed", () => {
		const before = [p("Buy milk")];
		const editor = editorWith(before, { at: [0, 0], offset: 8 });
		updateBlocks(editor, before, [p("Buy oat milk")]);
		expect(editor.selection?.focus).toEqual({ offset: 12, path: [0, 0] });
	});

	test("the caret's block deleted elsewhere does not stop the update", () => {
		const editor = editorWith(BEFORE, { at: [1, 0], offset: 1 });
		updateBlocks(editor, BEFORE, [p("One"), p("Three")]);
		expect(texts(editor)).toEqual(["One", "Three"]);
	});

	test("nothing changed: nothing is touched", () => {
		const editor = editorWith(BEFORE);
		const { children } = editor;
		expect(updateBlocks(editor, BEFORE, structuredClone(BEFORE))).toBe(
			children
		);
	});

	test("undo does not bring back what another device changed", () => {
		const editor = editorWith(BEFORE, { at: [0, 0], offset: 3 });
		editor.tf.insertText("!");
		const mine = [p("One!"), p("Two"), p("Three")];
		updateBlocks(editor, mine, [p("New"), ...mine]);
		editor.tf.undo();
		expect(texts(editor)).toEqual(["New", "One!", "Two", "Three"]);
	});
});
