/** What every file viewer gets from the file view around it. */
export interface ViewerProps {
	handle: FileSystemFileHandle;
	name: string;
	/** The file cannot be shown. */
	onFail: () => void;
	/** The first part of the file is on screen. */
	onReady: () => void;
}

/** The zoom steps of the viewers that scale their own content. */
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** The next zoom up (`1`) or down (`-1`) from `zoom`; the same at the ends. */
export const zoomStep = (zoom: number, direction: -1 | 1): number =>
	(direction === 1
		? ZOOMS.find((step) => step > zoom + 0.01)
		: ZOOMS.findLast((step) => step < zoom - 0.01)) ?? zoom;

/** The height a scroll area keeps free under the desktop title bar (index.css). */
export const barRoom = (element: Element): number =>
	Number.parseFloat(getComputedStyle(element).paddingTop) || 0;
