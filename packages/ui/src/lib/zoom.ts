/** The zoom steps of everything that scales a picture or a page. */
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export interface Size {
	height: number;
	width: number;
}

/** The next zoom up (`1`) or down (`-1`) from `zoom`; the same at the ends. */
export const zoomStep = (zoom: number, direction: -1 | 1): number =>
	(direction === 1
		? ZOOMS.find((step) => step > zoom + 0.01)
		: ZOOMS.findLast((step) => step < zoom - 0.01)) ?? zoom;

/**
 * The scale at which the whole picture is in view with `margin` free in all;
 * never above its own size.
 */
export const fitOf = (image: Size, area: Size, margin: Size): number =>
	image.width > 0 && area.width > margin.width && area.height > margin.height
		? Math.min(
				1,
				(area.width - margin.width) / image.width,
				(area.height - margin.height) / image.height
			)
		: 1;
