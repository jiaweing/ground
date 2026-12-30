/** What every file viewer gets from the file view around it. */
export interface ViewerProps {
	handle: FileSystemFileHandle;
	name: string;
	/** The file cannot be shown. */
	onFail: () => void;
	/** The first part of the file is on screen. */
	onReady: () => void;
}

/** The height a scroll area keeps free under the desktop title bar (index.css). */
export const barRoom = (element: Element): number =>
	Number.parseFloat(getComputedStyle(element).paddingTop) || 0;
