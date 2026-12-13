/** How far the on-screen keyboard reaches up from the bottom of the window. */
export const keyboardInset = (
	innerHeight: number,
	viewport: { height: number; offsetTop: number }
): number =>
	Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));

let watchers = 0;
let stopWatching: (() => void) | undefined;

/**
 * Keeps `--keyboard-inset` (the keyboard's height, 0 when it is down) and
 * `--visual-height` (the height left above it) on the root element while
 * anything is watching, so a bottom drawer can sit above the keyboard. Returns
 * a function that stops this watcher.
 */
export const watchKeyboard = (): (() => void) => {
	watchers += 1;
	const viewport = window.visualViewport;
	if (watchers === 1 && viewport) {
		const root = document.documentElement;
		const place = () => {
			const inset = keyboardInset(window.innerHeight, viewport);
			root.style.setProperty("--keyboard-inset", `${inset}px`);
			root.style.setProperty(
				"--visual-height",
				`${Math.round(viewport.height)}px`
			);
		};
		place();
		viewport.addEventListener("resize", place);
		viewport.addEventListener("scroll", place);
		stopWatching = () => {
			viewport.removeEventListener("resize", place);
			viewport.removeEventListener("scroll", place);
			root.style.removeProperty("--keyboard-inset");
			root.style.removeProperty("--visual-height");
		};
	}
	let stopped = false;
	return () => {
		if (stopped) {
			return;
		}
		stopped = true;
		watchers -= 1;
		if (watchers === 0) {
			stopWatching?.();
			stopWatching = undefined;
		}
	};
};
