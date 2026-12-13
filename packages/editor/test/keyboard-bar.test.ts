import { describe, expect, test } from "bun:test";
import { KEYS, type Path, type TElement, type Value } from "platejs";
import { createPlateEditor, type PlateEditor } from "platejs/react";
import { addBlockBelow } from "../src/react/block-gutter";
import { plugins } from "../src/react/ground-editor";
import { keyboardInset } from "../src/react/keyboard-bar";

// The phone's editing bar: docs/design/app-ui.md, Phone.

const p = (text = "", extra: Record<string, unknown> = {}): TElement => ({
	children: [{ text }],
	type: "p",
	...extra,
});

const editorAt = (value: Value, at: Path): PlateEditor => {
	const editor = createPlateEditor({ plugins, value });
	const point = editor.api.end(at);
	if (!point) {
		throw new Error(`no block at ${at.join(".")}`);
	}
	editor.tf.select(point);
	return editor;
};

describe("keyboard inset", () => {
	test("no keyboard: the bar sits at the bottom", () => {
		expect(keyboardInset(844, { height: 844, offsetTop: 0 })).toBe(0);
	});

	test("a keyboard that shrinks the visible area lifts the bar above it", () => {
		expect(keyboardInset(844, { height: 508, offsetTop: 0 })).toBe(336);
	});

	test("a page scrolled under the keyboard counts its offset", () => {
		expect(keyboardInset(844, { height: 508, offsetTop: 120 })).toBe(216);
	});

	test("never below zero", () => {
		expect(keyboardInset(500, { height: 508, offsetTop: 0 })).toBe(0);
	});
});

describe("indent and outdent from the bar", () => {
	test("Indent nests the block one step, Outdent takes it back", () => {
		const editor = editorAt([p("a"), p("b")], [1]);
		editor.tf.tab({ reverse: false });
		expect(editor.children[1]).toMatchObject({ indent: 1 });
		editor.tf.tab({ reverse: true });
		expect((editor.children[1] as TElement).indent).toBeUndefined();
	});

	test("a to-do keeps its list when indented", () => {
		const todo = p("task", {
			checked: false,
			indent: 1,
			listStyleType: "todo",
		});
		const editor = editorAt([p("a"), todo], [1]);
		editor.tf.tab({ reverse: false });
		expect(editor.children[1]).toMatchObject({
			indent: 2,
			listStyleType: "todo",
		});
	});
});

describe("+ on the bar", () => {
	test("adds a paragraph below and opens the slash menu in it", () => {
		const editor = editorAt([p("a"), p("b")], [0]);
		addBlockBelow(editor, [0]);
		expect(editor.children).toHaveLength(3);
		const added = editor.children[1] as TElement;
		expect(added.type).toBe("p");
		expect(added.children.some((child) => child.type === KEYS.slashInput)).toBe(
			true
		);
	});

	test("an empty paragraph is used, not doubled", () => {
		const editor = editorAt([p("a"), p()], [1]);
		addBlockBelow(editor, [1]);
		expect(editor.children).toHaveLength(2);
	});
});
