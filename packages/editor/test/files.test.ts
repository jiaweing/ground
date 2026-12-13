import { describe, expect, test } from "bun:test";
import { BlockSelectionPlugin } from "@platejs/selection/react";
import type { TElement, Value } from "platejs";
import { createPlateEditor, type PlateEditor } from "platejs/react";
import { type AddedFile, FilesPlugin } from "../src/react/files";
import { plugins } from "../src/react/ground-editor";

// Pasted files and block selection: "Files" and "Selection" in docs/design/app-ui.md.

const p = (text = ""): TElement => ({ children: [{ text }], type: "p" });

const editorWith = (value: Value): PlateEditor => {
	const editor = createPlateEditor({ plugins, value });
	const end = editor.api.end([0]);
	if (end) {
		editor.tf.select(end);
	}
	return editor;
};

/** A clipboard holding `files`, and `text` when given. */
const clipboard = (files: File[], text = ""): DataTransfer =>
	({
		files,
		getData: (type: string) => (type === "text/plain" ? text : ""),
		types: text ? ["Files", "text/plain"] : ["Files"],
	}) as unknown as DataTransfer;

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

const png = () => new File(["png"], "photo.png", { type: "image/png" });

describe("pasting files", () => {
	test("saves each file and puts it below the block with the caret", async () => {
		const editor = editorWith([p("one"), p("two")]);
		const saved: string[] = [];
		editor.setOption(FilesPlugin, "add", (file: File) => {
			saved.push(file.name);
			return Promise.resolve<AddedFile>({
				kind: "image",
				name: file.name,
				url: file.name,
			});
		});
		editor.tf.insertData(clipboard([png()]));
		await settle();
		expect(saved).toEqual(["photo.png"]);
		expect(editor.children.map((node) => node.type)).toEqual(["p", "img", "p"]);
		expect(editor.children[1]?.url).toBe("photo.png");
	});

	test("gives a file block its name", async () => {
		const editor = editorWith([p("one")]);
		editor.setOption(FilesPlugin, "add", () =>
			Promise.resolve<AddedFile>({
				kind: "file",
				name: "report.pdf",
				url: "report.pdf",
			})
		);
		editor.tf.insertData(
			clipboard([new File(["pdf"], "report.pdf", { type: "application/pdf" })])
		);
		await settle();
		expect(editor.children[1]).toMatchObject({
			name: "report.pdf",
			type: "file",
			url: "report.pdf",
		});
	});

	test("leaves out files the app does not keep", async () => {
		const editor = editorWith([p("one")]);
		editor.setOption(FilesPlugin, "add", () => Promise.resolve(null));
		editor.tf.insertData(clipboard([png()]));
		await settle();
		expect(editor.children).toHaveLength(1);
	});

	test("inlines nothing when the app saves no files", async () => {
		const editor = editorWith([p("one")]);
		editor.tf.insertData(clipboard([png()]));
		await settle();
		expect(editor.children.map((node) => node.type)).toEqual(["p"]);
	});

	test("pastes the text when the clipboard has text too", async () => {
		const editor = editorWith([p("one")]);
		let called = false;
		editor.setOption(FilesPlugin, "add", () => {
			called = true;
			return Promise.resolve(null);
		});
		editor.tf.insertData(clipboard([png()], " more"));
		await settle();
		expect(called).toBe(false);
		expect(editor.api.string([0])).toBe("one more");
	});
});

describe("block selection", () => {
	test("selects every top-level block, and not the lines inside them", () => {
		// The app's editor gives every block an id; these are the same.
		const editor = editorWith([
			{ ...p("one"), id: "a" },
			{ children: [{ ...p("inside"), id: "x" }], id: "b", type: "blockquote" },
			{ ...p("three"), id: "c" },
		]);
		editor.getApi(BlockSelectionPlugin).blockSelection.selectAll();
		const ids = editor.getOption(BlockSelectionPlugin, "selectedIds");
		expect([...(ids ?? [])].sort()).toEqual(["a", "b", "c"]);
	});
});
