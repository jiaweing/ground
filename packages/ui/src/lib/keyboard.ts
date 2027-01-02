/** How far the on-screen keyboard reaches up from the bottom of the window. */
export const keyboardInset = (
	innerHeight: number,
	viewport: { height: number; offsetTop: number }
): number =>
	Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop));

/** A window this much shorter than the screen has a keyboard under it. */
const KEYBOARD_SHARE = 0.7;

/**
 * Whether the keyboard is up. Most browsers leave the window its height and
 * only shrink what is visible; the Android app makes the window itself shorter.
 */
export const keyboardIsUp = (
	innerHeight: number,
	screenHeight: number,
	viewport: { height: number; offsetTop: number } | null
): boolean =>
	(viewport !== null && keyboardInset(innerHeight, viewport) > 0) ||
	innerHeight < screenHeight * KEYBOARD_SHARE;

/** Long enough for Android to ask the field for its keyboard after a touch. */
const AWAY_MS = 200;

let giveBack: (() => void) | undefined;

/**
 * Keeps a keyboard that was put away from coming back with this touch. Android
 * opens it after every handled touch while a field has the focus, so for that
 * moment the field says it wants none. An open keyboard is left alone.
 */
export const keepKeyboardAway = (): void => {
	const field = document.activeElement;
	giveBack?.();
	if (
		!(field instanceof HTMLElement) ||
		keyboardIsUp(
			window.innerHeight,
			window.screen.height,
			window.visualViewport
		)
	) {
		return;
	}
	const before = field.getAttribute("inputmode");
	field.setAttribute("inputmode", "none");
	const timer = window.setTimeout(() => giveBack?.(), AWAY_MS);
	giveBack = () => {
		window.clearTimeout(timer);
		giveBack = undefined;
		if (before === null) {
			field.removeAttribute("inputmode");
		} else {
			field.setAttribute("inputmode", before);
		}
	};
};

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
