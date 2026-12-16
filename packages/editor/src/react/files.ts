import type { FileDragItemNode } from "@platejs/dnd";
import {
	KEYS,
	type Path,
	type PluginConfig,
	type SlateEditor,
	type TElement,
} from "platejs";
import { createTPlatePlugin } from "platejs/react";

/** A file the app saved for the page, and how the page shows it. */
export interface AddedFile {
	kind: "audio" | "file" | "image" | "video";
	/** The file's name, shown on a file block. */
	name: string;
	/** Where the page points: `cover.png` for a file in `attachments/`. */
	url: string;
}

/** Saves a file dropped or pasted into the page; null when the page cannot hold it. */
export type AddFile = (file: File) => Promise<AddedFile | null>;

const TYPE_OF_KIND: Record<AddedFile["kind"], string> = {
	audio: KEYS.audio,
	file: KEYS.file,
	image: KEYS.img,
	video: KEYS.video,
};

const blockFor = ({ kind, name, url }: AddedFile): TElement => ({
	children: [{ text: "" }],
	type: TYPE_OF_KIND[kind],
	url,
	...(kind === "file" ? { name } : {}),
});

/**
 * Saves `files` through the app and puts their blocks at `at`, or below the
 * block with the caret.
 */
export const insertFiles = async (
	editor: SlateEditor,
	files: readonly File[],
	add: AddFile,
	at?: Path
): Promise<void> => {
	const added = await Promise.all(
		files.map((file) => add(file).catch(() => null))
	);
	const blocks = added
		.filter((file): file is AddedFile => file !== null)
		.map(blockFor);
	if (blocks.length === 0) {
		return;
	}
	editor.tf.insertNodes(
		blocks,
		at ? { at, select: true } : { nextBlock: true, select: true }
	);
};

/**
 * Asks for files and puts them where the caret is. An empty line makes room
 * for them.
 */
export const pickFiles = (
	editor: SlateEditor,
	add: AddFile,
	accept: string
): void => {
	const line = editor.api.block<TElement>();
	const input = document.createElement("input");
	input.type = "file";
	input.multiple = true;
	input.accept = accept;
	input.addEventListener("change", () => {
		insertFiles(editor, Array.from(input.files ?? []), add).then(
			() => {
				if (
					line &&
					line[0].type === KEYS.p &&
					editor.api.isEmpty(line[0]) &&
					editor.api.node(line[1])?.[0] === line[0] &&
					editor.children.length > 1
				) {
					editor.tf.removeNodes({ at: line[1] });
				}
			},
			() => undefined
		);
	});
	input.click();
};

type FilesConfig = PluginConfig<"files", { add: AddFile | null }>;

/** Whether a drop lands on a block, where the drag and drop plugin places the files. */
const onBlock = (target: EventTarget | null): boolean =>
	target instanceof Element && target.closest("[data-block-body]") !== null;

/**
 * Images and other files pasted or dropped into a page: the app saves each
 * one (option `add`) and the page embeds it, as `![[cover.png]]` in the
 * Markdown. Without `add`, files are left out rather than inlined.
 */
export const FilesPlugin = createTPlatePlugin<FilesConfig>({
	handlers: {
		// A drop on a block is placed by the drag and drop plugin, at its line.
		onDrop: ({ event, getOptions }) =>
			getOptions().add !== null &&
			(event.dataTransfer?.files.length ?? 0) > 0 &&
			onBlock(event.target),
	},
	key: "files",
	options: { add: null },
}).overrideEditor(({ editor, getOptions, tf: { insertData } }) => ({
	transforms: {
		insertData(data: DataTransfer) {
			const { add } = getOptions();
			const files = Array.from(data.files ?? []);
			if (!add || files.length === 0 || data.getData("text/plain")) {
				insertData(data);
				return;
			}
			insertFiles(editor, files, add).catch(() => undefined);
		},
	},
}));

/** Files dropped on a block go in at the drop line. */
export const dropFiles = ({
	dragItem,
	editor,
	target,
}: {
	dragItem: FileDragItemNode;
	editor: SlateEditor;
	target?: Path;
}): void => {
	const { add } = editor.getOptions(FilesPlugin);
	if (add && target) {
		insertFiles(editor, Array.from(dragItem.files), add, target).catch(
			() => undefined
		);
	}
};
