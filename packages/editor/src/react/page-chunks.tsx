"use client";

import { whenIdle } from "@ground/ui/lib/idle";
import { cn } from "@ground/ui/lib/utils";
import type { TElement } from "platejs";
import {
	createPlatePlugin,
	type PlateContent,
	type PlateEditor,
} from "platejs/react";
import {
	type ComponentProps,
	createContext,
	type JSX,
	type ReactNode,
	startTransition,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

type RenderChunk = NonNullable<
	ComponentProps<typeof PlateContent>["renderChunk"]
>;
type RenderChunkProps = Parameters<RenderChunk>[0];

/**
 * Long pages open on the part that fits the screen. The blocks are cut into
 * chunks: the first shows at once, the others follow one by one while the
 * browser is idle, sooner when they are scrolled to or the caret goes there.
 */
export const CHUNK_SIZE = 40;

/** A guess of a block's height, to keep the scrollbar close to right until it is there. */
const BLOCK_HEIGHT = 36;

/** How far outside the window a chunk counts as near. */
const NEAR_MARGIN = "600px 0px";

/** What the chunk's element holds: slate-react's own tree of the blocks. */
interface Leaf {
	index: number;
	node: TElement;
}

interface Hidden {
	leaves: () => readonly Leaf[];
	show: () => void;
}

/** The chunks of one editor that are not on the page yet, in page order. */
class PageChunks {
	private readonly hidden = new Set<Hidden>();
	private readonly now: {
		/** After the first render new chunks come from an edit, and show at once. */
		opened: boolean;
		/** The next chunk is asked for. */
		waiting: boolean;
	} = { opened: false, waiting: false };

	isFirst(leaf: Leaf | undefined): boolean {
		return this.now.opened || !leaf || leaf.index < CHUNK_SIZE;
	}

	open(): void {
		this.now.opened = true;
	}

	add(chunk: Hidden): () => void {
		this.hidden.add(chunk);
		this.next();
		return () => {
			this.hidden.delete(chunk);
		};
	}

	/** Puts the blocks from `from` to `to` on the page, for a selection that goes there. */
	show(editor: PlateEditor, from: number, to: number): void {
		if (this.hidden.size === 0) {
			return;
		}
		const nodes = new Set<unknown>(editor.children.slice(from, to + 1));
		for (const chunk of [...this.hidden]) {
			if (chunk.leaves().some((leaf) => nodes.has(leaf.node))) {
				this.hidden.delete(chunk);
				chunk.show();
			}
		}
	}

	/** Shows one more chunk each time the browser has nothing else to do. */
	private next(): void {
		if (this.now.waiting || this.hidden.size === 0) {
			return;
		}
		this.now.waiting = true;
		whenIdle(() => {
			this.now.waiting = false;
			const [chunk] = this.hidden;
			if (chunk) {
				this.hidden.delete(chunk);
				chunk.show();
				this.next();
			}
		});
	}
}

const chunksOf = new WeakMap<object, PageChunks>();

const pageChunks = (editor: object): PageChunks => {
	let chunks = chunksOf.get(editor);
	if (!chunks) {
		chunks = new PageChunks();
		chunksOf.set(editor, chunks);
	}
	return chunks;
};

/** Puts every block of the open page on the page at once. */
const showWholePage = (editor: PlateEditor): void =>
	pageChunks(editor).show(editor, 0, editor.children.length - 1);

/**
 * Shows the blocks the caret moves to, and all of a selection, before the
 * editor looks for them. The browser itself selects all on Ctrl+A, so the page
 * has to be whole by then.
 */
export const PageChunksPlugin = createPlatePlugin({
	handlers: {
		onKeyDown: ({ editor, event }) => {
			if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
				showWholePage(editor);
			}
		},
	},
	key: "pageChunks",
}).overrideEditor(({ editor, tf: { apply } }) => ({
	transforms: {
		apply(operation) {
			apply(operation);
			const { selection } = editor;
			if (operation.type === "set_selection" && selection) {
				const ends = [
					selection.anchor.path[0] ?? 0,
					selection.focus.path[0] ?? 0,
				];
				pageChunks(editor).show(editor, Math.min(...ends), Math.max(...ends));
			}
		},
	},
}));

/**
 * Whether the block is in or close to the window. Only those blocks get the
 * gutter, its menu and the drag listeners; a page of one chunk always does.
 */
export const NearContext = createContext(true);

/** `renderChunk` for the page's editor. Stable for as long as `editor` is. */
export const usePageChunks = (editor: object): RenderChunk => {
	useEffect(() => pageChunks(editor).open(), [editor]);
	return useMemo(() => chunkRenderer(pageChunks(editor)), [editor]);
};

const chunkRenderer =
	(chunks: PageChunks): RenderChunk =>
	({ attributes, children, lowest }) =>
		lowest ? (
			<Chunk
				attributes={attributes}
				chunks={chunks}
				leaves={() => leavesIn(children)}
			>
				{children}
			</Chunk>
		) : (
			children
		);

const leavesIn = (children: JSX.Element): readonly Leaf[] =>
	(children.props as { ancestor: { children: Leaf[] } }).ancestor.children;

function Chunk({
	attributes,
	children,
	chunks,
	leaves,
}: {
	attributes: RenderChunkProps["attributes"];
	children: ReactNode;
	chunks: PageChunks;
	leaves: () => readonly Leaf[];
}) {
	const [shown, setShown] = useState(() => chunks.isFirst(leaves()[0]));
	/** Null until the browser has said where the chunk is. */
	const [near, setNear] = useState<boolean | null>(null);
	const element = useRef<HTMLDivElement>(null);
	const current = useRef(leaves);
	useLayoutEffect(() => {
		current.current = leaves;
	});
	useEffect(() => {
		if (!shown) {
			return chunks.add({
				leaves: () => current.current(),
				show: () => setShown(true),
			});
		}
	}, [chunks, shown]);
	useEffect(() => {
		const { current: node } = element;
		if (!node) {
			return;
		}
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry?.isIntersecting) {
					setShown(true);
					// A gutter for each block is a lot at once on a slow phone: in short
					// steps, behind the text and what is typed.
					startTransition(() => setNear(true));
				} else if (!node.querySelector("[data-popup-open], [data-dragging]")) {
					// An open block menu or a drag that began here keeps its block.
					setNear(false);
				}
			},
			{ rootMargin: NEAR_MARGIN }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	return (
		<div
			{...attributes}
			className={cn(
				"flow-root",
				// Far away the browser skips laying it out and painting it. Near the
				// window it must not: that would cut off the gutter next to the text.
				shown &&
					near === false &&
					"[content-visibility:auto] print:[content-visibility:visible]"
			)}
			ref={element}
			style={{
				containIntrinsicBlockSize: `auto ${leaves().length * BLOCK_HEIGHT}px`,
			}}
		>
			{shown ? (
				<NearContext value={near === true}>{children}</NearContext>
			) : (
				<div
					contentEditable={false}
					data-slot="page-rest"
					style={{ height: leaves().length * BLOCK_HEIGHT }}
				/>
			)}
		</div>
	);
}
