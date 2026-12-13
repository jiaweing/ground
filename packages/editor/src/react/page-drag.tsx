import { DndPlugin } from "@platejs/dnd";
import { BlockSelectionPlugin } from "@platejs/selection/react";
import {
	KEYS,
	PathApi,
	type PluginConfig,
	type TElement,
	type TText,
} from "platejs";
import { createTPlatePlugin, type PlateEditor } from "platejs/react";
import { focusEditor } from "./block-transforms";

/** Pages dragged from the sidebar carry their workspace paths, one a line, as this type. */
export const PAGE_DRAG_TYPE = "application/x-ground-page";

/** How the open page links to another one: its title, and its path when the title is shared. */
export interface PageLink {
	title: string;
	url?: string;
}

/** The link for a page dragged in, by its workspace path; null for no link. */
export type LinkPage = (path: string) => PageLink | null;

/** Subpage blocks (key `page`) belong to their page's folder and stay. */
const SUBPAGE = "page";

const carriesPage = (event: { dataTransfer: DataTransfer | null }): boolean =>
	event.dataTransfer?.types.includes(PAGE_DRAG_TYPE) ?? false;

const mention = ({ title, url }: PageLink): TElement => ({
	children: [{ text: "" }],
	type: KEYS.mention,
	value: title,
	...(url ? { url } : {}),
});

/** The links, a space after each. */
const linksOf = (pages: PageLink[]) =>
	pages.flatMap((page): (TElement | TText)[] => [mention(page), { text: " " }]);

/**
 * Puts links to `pages` where they were dropped: in the line under the
 * pointer, or in a new line below an image, a code block or another block
 * that holds no links.
 */
const dropLinks = (
	editor: PlateEditor,
	event: unknown,
	pages: PageLink[]
): void => {
	const range = editor.api.findEventRange(event);
	const entry = range ? editor.api.block({ at: range.anchor }) : undefined;
	const inText =
		entry &&
		!editor.api.isVoid(entry[0]) &&
		entry[0].type !== KEYS.codeLine &&
		entry[0].type !== KEYS.codeBlock;
	if (range && inText) {
		editor.tf.select(range);
		editor.tf.insertNodes(linksOf(pages), { select: true });
	} else {
		const at = entry
			? PathApi.next(entry[1].slice(0, 1))
			: [editor.children.length];
		editor.tf.insertNodes(
			{ children: linksOf(pages), type: KEYS.p },
			{ at, select: true }
		);
	}
	focusEditor(editor);
};

type PageDropConfig = PluginConfig<"pageDrop", { link: LinkPage | null }>;

/**
 * A page dragged from the sidebar into the text becomes a link to it, as
 * `[[Title]]` in the Markdown. Option `link`, set by the app, names the
 * page for a path.
 */
export const PageDropPlugin = createTPlatePlugin<PageDropConfig>({
	handlers: {
		onDragOver: ({ event, getOptions }) => {
			if (!(getOptions().link && carriesPage(event))) {
				return false;
			}
			event.preventDefault();
			// The block drag and drop listens on the window and turns down drags it did not start.
			event.stopPropagation();
			event.dataTransfer.dropEffect = "link";
			return true;
		},
		onDrop: ({ editor, event, getOptions }) => {
			const { link } = getOptions();
			if (!(link && carriesPage(event))) {
				return false;
			}
			event.preventDefault();
			event.stopPropagation();
			const pages = event.dataTransfer
				.getData(PAGE_DRAG_TYPE)
				.split("\n")
				.flatMap((path) => {
					const page = path ? link(path) : null;
					return page ? [page] : [];
				});
			if (pages.length > 0) {
				dropLinks(editor, event, pages);
			}
			return true;
		},
	},
	key: "pageDrop",
	options: { link: null },
});

/** Blocks being dragged by their handle, for the sidebar to take in. */
export interface DraggedBlocks {
	/** Copies of the blocks, in page order. */
	nodes: TElement[];
	/** Takes the blocks out of the page they came from. */
	remove: () => void;
}

let watched: PlateEditor | null = null;

/** Lets the sidebar see block drags in `editor`; returns the cleanup. */
export const watchBlockDrags = (editor: PlateEditor): (() => void) => {
	watched = editor;
	return () => {
		if (watched === editor) {
			watched = null;
		}
	};
};

const entryOf = (editor: PlateEditor, id: string) =>
	editor.api.node<TElement>({ at: [], match: { id } });

/**
 * The blocks dragged by their handle right now, or null when none are, or
 * when one is a subpage, which cannot leave its page's folder this way.
 */
export const draggedBlocks = (): DraggedBlocks | null => {
	const editor = watched;
	if (!editor?.getOption(DndPlugin, "isDragging")) {
		return null;
	}
	const dragging = editor.getOption(DndPlugin, "draggingId");
	let ids: string[] = [];
	if (Array.isArray(dragging)) {
		ids = dragging;
	} else if (dragging) {
		ids = [dragging];
	}
	const entries = ids
		.flatMap((id) => {
			const entry = entryOf(editor, id);
			return entry ? [entry] : [];
		})
		.sort((a, b) => PathApi.compare(a[1], b[1]));
	if (entries.length === 0 || entries.some(([node]) => node.type === SUBPAGE)) {
		return null;
	}
	return {
		nodes: entries.map(([node]) => structuredClone(node)),
		remove: () => {
			editor.setOption(BlockSelectionPlugin, "selectedIds", new Set());
			editor.tf.withoutNormalizing(() => {
				for (const id of [...ids].reverse()) {
					const entry = entryOf(editor, id);
					if (entry) {
						editor.tf.removeNodes({ at: entry[1] });
					}
				}
				if (editor.children.length === 0) {
					editor.tf.insertNodes(
						{ children: [{ text: "" }], type: KEYS.p },
						{ at: [0] }
					);
				}
			});
		},
	};
};
