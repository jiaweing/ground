import { describe, expect, test } from "bun:test";
import type { Path, TElement, Value } from "platejs";
import { createPlateEditor, type PlateEditor } from "platejs/react";
import { insertBlockKind, setBlockKind } from "../src/react/block-transforms";
import { plugins } from "../src/react/ground-editor";

// Headless editor with Ground's plugins: "Leaving a block" in docs/design/app-ui.md.

const p = (text = "", extra: Record<string, unknown> = {}): TElement => ({
	children: [{ text }],
	type: "p",
	...extra,
});
const quote = (...children: TElement[]): TElement => ({
	children,
	type: "blockquote",
});
const callout = (...children: TElement[]): TElement => ({
	children,
	icon: "💡",
	type: "callout",
	variant: "note",
});
const toggle = (text = ""): TElement => ({
	children: [{ text }],
	type: "toggle",
});

/** An editor with the caret at the end of the block at `at`. */
const editorAt = (value: Value, at: Path): PlateEditor => {
	const editor = createPlateEditor({ plugins, value });
	const point = editor.api.end(at);
	if (!point) {
		throw new Error(`no block at ${at.join(".")}`);
	}
	editor.tf.select(point);
	return editor;
};

/** Types `text` one character at a time, like a keyboard. */
const type = (editor: PlateEditor, text: string) => {
	for (const char of text) {
		editor.tf.insertText(char);
	}
};

const blockPath = (editor: PlateEditor) => editor.api.block()?.[1];

describe("Enter on an empty last line leaves the block", () => {
	test("callout: the empty last line moves out below as a paragraph", () => {
		const editor = editorAt([p("top"), callout(p("a"), p())], [1, 1]);
		editor.tf.insertBreak();
		expect(editor.children).toEqual([p("top"), callout(p("a")), p()]);
		expect(blockPath(editor)).toEqual([2]);
		// Later blocks no longer land in the callout.
		type(editor, "b");
		editor.tf.insertBreak();
		expect(editor.children).toEqual([p("top"), callout(p("a")), p("b"), p()]);
	});

	test("callout: an empty line in the middle stays a line in the callout", () => {
		const editor = editorAt([callout(p("a"), p(), p("c"))], [0, 1]);
		editor.tf.insertBreak();
		expect((editor.children[0] as TElement).children).toHaveLength(4);
	});

	test("callout: Enter on its only, empty line turns it into a paragraph", () => {
		const editor = editorAt([p("top"), callout(p())], [1, 0]);
		editor.tf.insertBreak();
		expect(editor.children).toEqual([p("top"), p()]);
	});

	test("toggle: Enter on an empty toggle makes it a paragraph", () => {
		const editor = editorAt([p("top"), toggle()], [1]);
		editor.tf.insertBreak();
		expect(editor.children).toEqual([p("top"), p()]);
	});

	test("toggle: Enter on an empty toggle keeps its indent", () => {
		const editor = editorAt([toggle("t"), { ...toggle(), indent: 1 }], [1]);
		editor.tf.insertBreak();
		expect(editor.children[1]).toEqual(p("", { indent: 1 }));
	});

	test("quote made from the slash menu: Enter, Enter leaves it", () => {
		const editor = editorAt([p("top"), p()], [1]);
		insertBlockKind(editor, "blockquote");
		type(editor, "a");
		editor.tf.insertBreak();
		editor.tf.insertBreak();
		expect(editor.children).toEqual([p("top"), quote(p("a")), p()]);
		expect(blockPath(editor)).toEqual([2]);
	});

	test("quote made with Turn into keeps the caret and leaves on Enter, Enter", () => {
		const editor = editorAt([p("top"), p("a")], [1]);
		setBlockKind(editor, "blockquote", [1]);
		expect(editor.children).toEqual([p("top"), quote(p("a"))]);
		editor.tf.insertBreak();
		editor.tf.insertBreak();
		expect(editor.children).toEqual([p("top"), quote(p("a")), p()]);
	});

	test("quote made with > : Enter, Enter leaves it", () => {
		const editor = editorAt([p("top"), p()], [1]);
		type(editor, "> a");
		editor.tf.insertBreak();
		editor.tf.insertBreak();
		expect(editor.children).toEqual([p("top"), quote(p("a")), p()]);
	});
});

describe("Markdown shortcuts inside quote, callout and toggle", () => {
	const codeBlock = (extra: Record<string, unknown> = {}) => ({
		children: [{ children: [{ text: "" }], type: "code_line" }],
		type: "code_block",
		...extra,
	});

	test("``` on a toggle line makes a code block", () => {
		const editor = editorAt([p("top"), toggle()], [1]);
		type(editor, "```");
		expect(editor.children).toEqual([p("top"), codeBlock()]);
		expect(blockPath(editor)).toEqual([1, 0]);
	});

	test("``` on a line inside a toggle makes a code block inside it", () => {
		const editor = editorAt([toggle("t"), p("", { indent: 1 })], [1]);
		type(editor, "```");
		expect(editor.children).toEqual([toggle("t"), codeBlock({ indent: 1 })]);
	});

	test("``` in a quote replaces the line, outside the quote", () => {
		const editor = editorAt([quote(p("a"), p())], [0, 1]);
		type(editor, "```");
		expect(editor.children).toEqual([quote(p("a")), codeBlock()]);
		expect(blockPath(editor)).toEqual([1, 0]);
	});

	test("``` on the only line of a quote replaces the quote", () => {
		const editor = editorAt([p("top"), quote(p())], [1, 0]);
		type(editor, "```");
		expect(editor.children).toEqual([p("top"), codeBlock()]);
	});

	test("# in a callout makes a heading inside it", () => {
		const editor = editorAt([callout(p())], [0, 0]);
		type(editor, "# x");
		expect(editor.children).toEqual([
			callout({ children: [{ text: "x" }], type: "h1" }),
		]);
	});

	test("a fence after text stays text", () => {
		const editor = editorAt([toggle("a")], [0]);
		type(editor, "```");
		expect(editor.children).toEqual([toggle("a```")]);
	});
});

describe("Backspace at the start of the first line", () => {
	test("quote: the empty first line becomes a paragraph", () => {
		const editor = editorAt([p("top"), quote(p(), p("b"))], [1, 0]);
		editor.tf.deleteBackward("character");
		expect(editor.children).toEqual([p("top"), p(), quote(p("b"))]);
	});

	test("callout: its only, empty line becomes a paragraph", () => {
		const editor = editorAt([p("top"), callout(p())], [1, 0]);
		editor.tf.deleteBackward("character");
		expect(editor.children).toEqual([p("top"), p()]);
		expect(blockPath(editor)).toEqual([1]);
	});

	test("callout: the empty first line comes out above the rest", () => {
		const editor = editorAt([p("top"), callout(p(), p("b"))], [1, 0]);
		editor.tf.deleteBackward("character");
		expect(editor.children).toEqual([p("top"), p(), callout(p("b"))]);
	});

	test("toggle: an empty toggle becomes a paragraph", () => {
		const editor = editorAt([p("top"), toggle()], [1]);
		editor.tf.deleteBackward("character");
		expect(editor.children).toEqual([p("top"), p()]);
	});

	test("a second Backspace joins the line above as usual", () => {
		const editor = editorAt([p("top"), toggle()], [1]);
		editor.tf.deleteBackward("character");
		editor.tf.deleteBackward("character");
		expect(editor.children).toEqual([p("top")]);
	});
});

describe("Turn into and list shortcuts", () => {
	test("Turn into Callout wraps the block and keeps its text", () => {
		const editor = editorAt([p("a")], [0]);
		setBlockKind(editor, "callout", [0]);
		expect(editor.children).toEqual([callout(p("a"))]);
	});

	test("Turn into Callout from a heading or a list item keeps only the text", () => {
		const editor = editorAt(
			[
				{ children: [{ text: "h" }], type: "h2" },
				p("li", { indent: 1, listStyleType: "disc" }),
			],
			[0]
		);
		setBlockKind(editor, "callout", [0]);
		setBlockKind(editor, "callout", [1]);
		expect(editor.children).toEqual([callout(p("h")), callout(p("li"))]);
	});

	test("Turn into switches quote and callout, and back to text", () => {
		const editor = editorAt([quote(p("a"), p("b"))], [0, 0]);
		setBlockKind(editor, "callout", [0]);
		expect(editor.children).toEqual([callout(p("a"), p("b"))]);
		setBlockKind(editor, "blockquote", [0]);
		expect(editor.children).toEqual([quote(p("a"), p("b"))]);
		setBlockKind(editor, "h1", [0]);
		expect(editor.children).toEqual([
			{ children: [{ text: "a" }], type: "h1" },
			p("b"),
		]);
	});

	test("[] on a to-do keeps the to-do", () => {
		const todo = { checked: false, indent: 1, listStyleType: "todo" };
		const editor = editorAt([p("", todo)], [0]);
		type(editor, "[] ");
		expect(editor.children).toEqual([p("", todo)]);
		type(editor, "x");
		expect(editor.children).toEqual([p("x", todo)]);
	});

	test("[x] on a to-do checks it", () => {
		const editor = editorAt(
			[p("", { checked: false, indent: 1, listStyleType: "todo" })],
			[0]
		);
		type(editor, "[x] ");
		expect(editor.children).toEqual([
			p("", { checked: true, indent: 1, listStyleType: "todo" }),
		]);
	});

	test("[] on a paragraph still makes a to-do", () => {
		const editor = editorAt([p()], [0]);
		type(editor, "[] ");
		expect(editor.children).toEqual([
			p("", { checked: false, indent: 1, listStyleType: "todo" }),
		]);
	});

	test("- on a bullet keeps the bullet", () => {
		const bullet = { indent: 1, listStyleType: "disc" };
		const editor = editorAt([p("", bullet)], [0]);
		type(editor, "- ");
		expect(editor.children).toEqual([p("", bullet)]);
	});
});

describe("removing every block", () => {
	test("leaves one empty paragraph to type in", () => {
		const editor = createPlateEditor({
			plugins,
			value: [p("one"), p("two"), p("three")],
		});
		editor.tf.removeNodes({ at: [2] });
		editor.tf.removeNodes({ at: [1] });
		editor.tf.removeNodes({ at: [0] });
		expect(editor.children).toHaveLength(1);
		expect(editor.children[0]?.type).toBe("p");
		editor.tf.insertText("again");
		expect(editor.children).toHaveLength(1);
		expect(editor.api.string([])).toBe("again");
	});
});
