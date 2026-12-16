import type { TElement } from "platejs";

/**
 * Dragging between the sidebar and the open page. The sidebar shows before
 * the editor is there, so nothing here loads the editor.
 */

/** Pages dragged from the sidebar carry their workspace paths, one a line, as this type. */
export const PAGE_DRAG_TYPE = "application/x-ground-page";

/** Blocks being dragged by their handle, for the sidebar to take in. */
export interface DraggedBlocks {
	/** Copies of the blocks, in page order. */
	nodes: TElement[];
	/** Takes the blocks out of the page they came from. */
	remove: () => void;
}

let watched: (() => DraggedBlocks | null) | null = null;

/** The open editor says what is dragged in it; returns the cleanup. */
export const watchDrags = (read: () => DraggedBlocks | null): (() => void) => {
	watched = read;
	return () => {
		if (watched === read) {
			watched = null;
		}
	};
};

/** The blocks dragged in the open page right now, or null when none are. */
export const draggedBlocks = (): DraggedBlocks | null => watched?.() ?? null;
