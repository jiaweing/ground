"use client";

import {
	BlockquoteRules,
	BoldRules,
	CodeRules,
	HeadingRules,
	HighlightRules,
	HorizontalRuleRules,
	ItalicRules,
	StrikethroughRules,
} from "@platejs/basic-nodes";
import {
	BlockquotePlugin,
	BoldPlugin,
	CodePlugin,
	H1Plugin,
	H2Plugin,
	H3Plugin,
	H4Plugin,
	H5Plugin,
	H6Plugin,
	HighlightPlugin,
	HorizontalRulePlugin,
	ItalicPlugin,
	KbdPlugin,
	StrikethroughPlugin,
	SubscriptPlugin,
	SuperscriptPlugin,
	UnderlinePlugin,
} from "@platejs/basic-nodes/react";
import { CalloutPlugin } from "@platejs/callout/react";
import { CodeBlockRules } from "@platejs/code-block";
import { CodeBlockPlugin, CodeLinePlugin } from "@platejs/code-block/react";
import { DatePlugin } from "@platejs/date/react";
import { DndPlugin } from "@platejs/dnd";
import { IndentPlugin } from "@platejs/indent/react";
import { LinkPlugin } from "@platejs/link/react";
import {
	BulletedListRules,
	OrderedListRules,
	TaskListRules,
} from "@platejs/list";
import { ListPlugin } from "@platejs/list/react";
import {
	AudioPlugin,
	FilePlugin,
	ImagePlugin,
	VideoPlugin,
} from "@platejs/media/react";
import { MentionPlugin } from "@platejs/mention/react";
import { BlockSelectionPlugin } from "@platejs/selection/react";
import { SlashInputPlugin, SlashPlugin } from "@platejs/slash-command/react";
import {
	TableCellHeaderPlugin,
	TableCellPlugin,
	TablePlugin,
	TableRowPlugin,
} from "@platejs/table/react";
import { TogglePlugin } from "@platejs/toggle/react";
import { KEYS, type TElement, type Value } from "platejs";
import {
	createPlatePlugin,
	Plate,
	PlateContainer,
	PlateContent,
	usePlateEditor,
} from "platejs/react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { type AIAction, type EditorAI, WRITE_ACTIONS } from "../lib/ai";
import { BLOCK_ITEMS } from "../lib/blocks";
import { type DictationHandle, dictationHandle } from "../lib/dictation";
import { pageImages } from "../lib/page-images";
import {
	AIPanel,
	type AITarget,
	AskAISelection,
	aiTarget,
	releaseTarget,
} from "./ai-panel";
import {
	BlockDraggable,
	BlockMenu,
	type BlockMenuAnchor,
	pointAnchor,
} from "./block-gutter";
import { insertBlockKind, insertSubpage } from "./block-transforms";
import { CaretBlockPlugin } from "./caret-block";
import {
	BlockList,
	BlockquoteElement,
	CalloutElement,
	CodeBlockElement,
	CodeLeaf,
	CodeLineElement,
	DateElement,
	type EditorLinks,
	EditorLinksContext,
	EquationElement,
	H1Element,
	H2Element,
	H3Element,
	H4Element,
	H5Element,
	H6Element,
	HighlightLeaf,
	HrElement,
	ImageElement,
	InlineEquationElement,
	KbdLeaf,
	LinkElement,
	MediaFileElement,
	MentionElement,
	ParagraphElement,
	SubpageElement,
	TableCellElement,
	TableElement,
	TableHeaderCellElement,
	TableRowElement,
	ToggleElement,
} from "./elements";
import { type AddFile, dropFiles, FilesPlugin, pickFiles } from "./files";
import { KeyboardBar } from "./keyboard-bar";
import { LeaveBlockPlugin } from "./leave-block";
import { CHUNK_SIZE, PageChunksPlugin, usePageChunks } from "./page-chunks";
import { type LinkPage, PageDropPlugin, watchBlockDrags } from "./page-drag";
import { PageLightbox } from "./page-lightbox";
import {
	SlashInputElement,
	SlashMenuContext,
	type SlashMenuSource,
} from "./slash-menu";

/** A subpage block: `value` is the child page's title (see @ground/markdown nodes). */
const SubpagePlugin = createPlatePlugin({
	key: "page",
	node: { component: SubpageElement, isElement: true, isVoid: true },
});

/**
 * A page always keeps one block to type in: removing every block (Ctrl+A
 * twice, then Delete) leaves an empty paragraph, not an editor with none.
 */
const KeepOneBlockPlugin = createPlatePlugin({
	key: "keepOneBlock",
}).overrideEditor(({ editor, tf: { normalizeNode } }) => ({
	transforms: {
		normalizeNode(entry, options) {
			if (entry[1].length === 0 && editor.children.length === 0) {
				editor.tf.insertNodes(
					{ children: [{ text: "" }], type: KEYS.p },
					{ at: [0], select: true }
				);
				return;
			}
			normalizeNode(entry, options);
		},
	},
}));

const EquationPlugin = createPlatePlugin({
	key: KEYS.equation,
	node: { component: EquationElement, isElement: true, isVoid: true },
});

const InlineEquationPlugin = createPlatePlugin({
	key: KEYS.inlineEquation,
	node: {
		component: InlineEquationElement,
		isElement: true,
		isInline: true,
		isVoid: true,
	},
});

/** Blocks that can sit in a list or be indented. */
const INDENTABLE = [
	...KEYS.heading,
	KEYS.p,
	KEYS.blockquote,
	KEYS.codeBlock,
	KEYS.toggle,
	KEYS.callout,
	KEYS.img,
];

function DragAndDrop({ children }: { children: ReactNode }) {
	return <DndProvider backend={HTML5Backend}>{children}</DndProvider>;
}

/** A new subpage the app made: its title, and how to open it. */
export interface CreatedSubpage {
	open: () => void;
	title: string;
}

/**
 * The slash menu with what the app can do: "Image" and "File", which ask for
 * files and put them here, and "Page", which makes a subpage, puts its block
 * here and opens it.
 */
const slashItems = (
	addFile: AddFile | undefined,
	createSubpage: (() => Promise<CreatedSubpage | null>) | undefined
): SlashMenuSource => ({
	items: BLOCK_ITEMS.filter(
		(item) =>
			item.group === "Basic" ||
			(item.group === "Media" && addFile) ||
			(item.kind === "page" && createSubpage)
	),
	run: (editor, kind) => {
		if (kind === "img" || kind === "file") {
			if (addFile) {
				pickFiles(editor, addFile, kind === "img" ? "image/*" : "");
			}
			return;
		}
		if (!(kind === "page" && createSubpage)) {
			insertBlockKind(editor, kind);
			return;
		}
		createSubpage().then(
			(created) => {
				if (created) {
					insertSubpage(editor, created.title);
					setTimeout(created.open, 0);
				}
			},
			() => undefined
		);
	},
});

/** "Ask AI" opens the prompt; the others run at once. */
const ASK: AIAction = {
	aliases: ["ai", "prompt"],
	id: "ask",
	instruction: "",
	label: "Ask AI",
};

const SLASH_AI = [ASK, ...WRITE_ACTIONS];

/** Ground's Plate plugins, exported for the headless editor tests. */
export const plugins = [
	H1Plugin.configure({
		inputRules: [HeadingRules.markdown()],
		node: { component: H1Element },
	}),
	H2Plugin.configure({
		inputRules: [HeadingRules.markdown()],
		node: { component: H2Element },
	}),
	H3Plugin.configure({
		inputRules: [HeadingRules.markdown()],
		node: { component: H3Element },
	}),
	H4Plugin.configure({
		inputRules: [HeadingRules.markdown()],
		node: { component: H4Element },
	}),
	H5Plugin.configure({
		inputRules: [HeadingRules.markdown()],
		node: { component: H5Element },
	}),
	H6Plugin.configure({
		inputRules: [HeadingRules.markdown()],
		node: { component: H6Element },
	}),
	BlockquotePlugin.configure({
		inputRules: [BlockquoteRules.markdown()],
		node: { component: BlockquoteElement },
	}),
	HorizontalRulePlugin.configure({
		inputRules: [HorizontalRuleRules.markdown({ variant: "-" })],
		node: { component: HrElement },
	}),
	BoldPlugin.configure({
		inputRules: [BoldRules.markdown({ variant: "*" })],
	}),
	ItalicPlugin.configure({
		inputRules: [
			ItalicRules.markdown({ variant: "*" }),
			ItalicRules.markdown({ variant: "_" }),
		],
	}),
	UnderlinePlugin,
	StrikethroughPlugin.configure({
		inputRules: [StrikethroughRules.markdown()],
	}),
	CodePlugin.configure({
		inputRules: [CodeRules.markdown()],
		node: { component: CodeLeaf },
	}),
	HighlightPlugin.configure({
		inputRules: [HighlightRules.markdown({ variant: "==" })],
		node: { component: HighlightLeaf },
	}),
	SubscriptPlugin,
	SuperscriptPlugin,
	KbdPlugin.withComponent(KbdLeaf),
	CodeBlockPlugin.configure({
		inputRules: [CodeBlockRules.markdown({ on: "match" })],
		node: { component: CodeBlockElement },
	}),
	CodeLinePlugin.withComponent(CodeLineElement),
	CalloutPlugin.withComponent(CalloutElement),
	TogglePlugin.withComponent(ToggleElement),
	LinkPlugin.withComponent(LinkElement),
	TablePlugin.withComponent(TableElement),
	TableRowPlugin.withComponent(TableRowElement),
	TableCellPlugin.withComponent(TableCellElement),
	TableCellHeaderPlugin.withComponent(TableHeaderCellElement),
	// Pasted and dropped files go to FilesPlugin, which saves them next to the page.
	ImagePlugin.configure({
		node: { component: ImageElement },
		options: { disableUploadInsert: true },
	}),
	VideoPlugin.withComponent(MediaFileElement),
	AudioPlugin.withComponent(MediaFileElement),
	FilePlugin.withComponent(MediaFileElement),
	FilesPlugin,
	// A page dragged in from the sidebar becomes a link to it.
	PageDropPlugin,
	MentionPlugin.withComponent(MentionElement),
	DatePlugin.withComponent(DateElement),
	SubpagePlugin,
	EquationPlugin,
	InlineEquationPlugin,
	IndentPlugin.configure({
		inject: { isBlock: true, targetPlugins: INDENTABLE },
		options: { indentMax: 8 },
	}),
	SlashPlugin.configure({
		options: {
			triggerQuery: (editor) =>
				!editor.api.some({ match: { type: KEYS.codeBlock } }),
		},
	}),
	SlashInputPlugin.withComponent(SlashInputElement),
	DndPlugin.configure({
		options: { enableScroller: true, onDropFiles: dropFiles },
		render: { aboveNodes: BlockDraggable, aboveSlate: DragAndDrop },
	}),
	// Drag from the margin to select blocks, Esc or Ctrl+A twice to select
	// them by keyboard, right-click a selection for the block menu.
	BlockSelectionPlugin.configure({
		options: {
			areaOptions: { features: { singleTap: { allow: false }, touch: false } },
			enableContextMenu: true,
			isSelectable: (_element, path) => path.length === 1,
		},
	}).overrideEditor(
		({
			api,
			getOption,
			setOption,
			tf: { escape: toBlock, selectAll, setSelection },
		}) => {
			// Selected blocks take the keys through a hidden input. Focus moving
			// there makes the editor report its caret once more, which the
			// plugin reads as a click in the text that clears the selection.
			// Esc and Ctrl+A move the focus themselves and keep the blocks.
			let moving = false;
			const keep = (handled: boolean | undefined) => {
				if (handled && getOption("isSelectingSome")) {
					moving = true;
					try {
						api.blockSelection.focus();
					} finally {
						moving = false;
					}
				}
				return handled;
			};
			return {
				transforms: {
					escape: () => keep(toBlock()),
					selectAll: () => {
						moving = true;
						try {
							return keep(selectAll());
						} finally {
							moving = false;
						}
					},
					setSelection: (props) => {
						const ids = getOption("selectedIds");
						setSelection(props);
						if (moving && ids && ids.size > 0) {
							setOption("selectedIds", ids);
						}
					},
				},
			};
		}
	),
	CaretBlockPlugin,
	ListPlugin.configure({
		inject: { targetPlugins: INDENTABLE },
		inputRules: [
			BulletedListRules.markdown({ variant: "-" }),
			BulletedListRules.markdown({ variant: "*" }),
			OrderedListRules.markdown({ variant: "." }),
			TaskListRules.markdown(),
			TaskListRules.markdown({ checked: true }),
		],
		render: { belowNodes: BlockList },
	}),
	KeepOneBlockPlugin,
	PageChunksPlugin,
	// Last, so it sees Enter, Backspace and typing before the plugins above.
	LeaveBlockPlugin,
];

export type { AddedFile, AddFile } from "./files";
export type { LinkPage, PageLink } from "./page-drag";

/** A page body as the editor holds it. */
export type EditorValue = Value;

export interface GroundEditorProps extends EditorLinks {
	/** Saves a pasted or dropped file next to the page; leave out to paste files as nothing. */
	addFile?: AddFile;
	/** AI writing; leave out when no chat model works, and the editor shows none. */
	ai?: EditorAI;
	/** Makes a subpage for the slash menu's "Page"; leave out to hide that item. */
	createSubpage?: () => Promise<CreatedSubpage | null>;
	/** Names a page dragged in from the sidebar, by its path, for the link it becomes. */
	linkPage?: LinkPage;
	/** Called with the new value after each edit. */
	onChange: (value: Value) => void;
	/** Called once the editor is ready, with what dictation needs; returns the cleanup. */
	onEditor?: (handle: DictationHandle) => (() => void) | undefined;
	/** The page body, read once when the editor mounts. Remount (`key`) to load another page. */
	value: Value;
}

/** The page editor: Plate with Ground's blocks, Markdown shortcuts and styles. */
export function GroundEditor({
	addFile,
	ai,
	createSubpage,
	linkPage,
	onChange,
	onEditor,
	openPage,
	openUrl,
	resolveFile,
	value,
}: GroundEditorProps) {
	const editor = usePlateEditor({
		chunking: { chunkSize: CHUNK_SIZE },
		components: { [KEYS.p]: ParagraphElement },
		plugins,
		value,
	});
	const renderChunk = usePageChunks(editor);
	const [lightbox, setLightbox] = useState<{
		images: TElement[];
		start: number;
	} | null>(null);
	const openImage = useCallback(
		(element: TElement) => {
			const images = pageImages(editor.children);
			const start = images.indexOf(element);
			if (start !== -1) {
				setLightbox({ images, start });
			}
		},
		[editor]
	);
	const links = useMemo(
		() => ({ openImage, openPage, openUrl, resolveFile }),
		[openImage, openPage, openUrl, resolveFile]
	);
	useEffect(() => onEditor?.(dictationHandle(editor)), [editor, onEditor]);
	useEffect(() => {
		editor.setOption(FilesPlugin, "add", addFile ?? null);
	}, [editor, addFile]);
	useEffect(() => {
		editor.setOption(PageDropPlugin, "link", linkPage ?? null);
	}, [editor, linkPage]);
	// Blocks dragged by their handle can be dropped on a page in the sidebar.
	useEffect(() => watchBlockDrags(editor), [editor]);
	const [menu, setMenu] = useState<{
		anchor: BlockMenuAnchor;
		element: TElement;
		key: string;
	} | null>(null);
	const [panel, setPanel] = useState<{
		action: AIAction | null;
		target: AITarget;
	} | null>(null);
	const slash = useMemo<SlashMenuSource>(() => {
		const blocks = slashItems(addFile, createSubpage);
		if (!ai) {
			return blocks;
		}
		return {
			...blocks,
			actions: SLASH_AI,
			runAction: (current, id) => {
				const target = aiTarget(current, ai, "write");
				const action = SLASH_AI.find((entry) => entry.id === id);
				if (target && action) {
					setPanel({ action: action === ASK ? null : action, target });
				}
			},
		};
	}, [addFile, ai, createSubpage]);
	const openOnSelection = () => {
		const target = ai ? aiTarget(editor, ai, "edit") : null;
		if (target) {
			setPanel({ action: null, target });
		}
	};
	return (
		<EditorLinksContext value={links}>
			<SlashMenuContext value={slash}>
				<Plate
					editor={editor}
					onValueChange={({ value: next }) => {
						onChange(next);
					}}
				>
					<PlateContainer
						className="-mx-5 px-5 md:-mx-24 md:px-24"
						data-plate-selectable="true"
						onContextMenu={(event) => {
							// Reaches here when the right-click selected a block, not when it
							// was on text being edited: that keeps the browser's menu.
							const [first] = editor
								.getApi(BlockSelectionPlugin)
								.blockSelection.getNodes({ sort: true });
							if (first) {
								event.preventDefault();
								setMenu({
									anchor: pointAnchor(event.clientX, event.clientY),
									element: first[0] as TElement,
									key: `${event.clientX},${event.clientY}`,
								});
							}
						}}
						onPointerDownCapture={(event) => {
							// A long press on a phone keeps the system's text menu.
							editor.setOption(
								BlockSelectionPlugin,
								"enableContextMenu",
								event.pointerType !== "touch"
							);
						}}
					>
						<PlateContent
							aria-label="Page content"
							className="min-h-[30vh] pb-[30vh] text-base leading-[1.6] outline-none print:min-h-0 print:pb-0 [&_strong]:font-medium"
							renderChunk={renderChunk}
						/>
					</PlateContainer>
					{menu ? (
						<BlockMenu
							anchor={menu.anchor}
							editor={editor}
							element={menu.element}
							key={menu.key}
							onOpenChange={(open) => {
								if (!open) {
									setMenu(null);
								}
							}}
						/>
					) : null}
					{lightbox ? (
						<PageLightbox {...lightbox} onClosed={() => setLightbox(null)} />
					) : null}
					<KeyboardBar />
					{ai && !panel ? <AskAISelection onOpen={openOnSelection} /> : null}
					{ai && panel ? (
						<AIPanel
							action={panel.action}
							ai={ai}
							onClose={() => {
								releaseTarget(panel.target);
								setPanel(null);
							}}
							target={panel.target}
						/>
					) : null}
				</Plate>
			</SlashMenuContext>
		</EditorLinksContext>
	);
}
