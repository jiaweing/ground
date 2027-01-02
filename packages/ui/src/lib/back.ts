/**
 * What lies over the page (drawers, dialogs, viewers), for the Android app:
 * there Back closes these first (docs/design/app-ui.md, Drawers and sheets).
 */

interface Layer {
	close: () => void;
	/** Whether it is on its way out already, so Back is for the one below. */
	isClosing: () => boolean;
}

/** The newest last. */
let layers: readonly Layer[] = [];
let tell: ((open: boolean) => void) | undefined;

const change = (next: readonly Layer[]) => {
	const was = layers.length > 0;
	layers = next;
	const is = layers.length > 0;
	if (is !== was) {
		tell?.(is);
	}
};

/** Adds a layer on top. Returns what takes it away again. */
export const addLayer = (
	close: () => void,
	isClosing: () => boolean = () => false
): (() => void) => {
	const layer: Layer = { close, isClosing };
	change([...layers, layer]);
	return () => change(layers.filter((each) => each !== layer));
};

/** Closes the layer on top. False when there is none. */
export const closeTopLayer = (): boolean => {
	const top = layers.filter((layer) => !layer.isClosing()).at(-1);
	top?.close();
	return top !== undefined;
};

/** Calls `listener` when the first layer opens and when the last one is gone. */
export const watchLayers = (
	listener: (open: boolean) => void
): (() => void) => {
	tell = listener;
	if (layers.length > 0) {
		listener(true);
	}
	return () => {
		tell = undefined;
		listener(false);
	};
};
