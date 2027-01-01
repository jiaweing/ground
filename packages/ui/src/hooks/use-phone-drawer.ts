"use client";

import { drawerRest } from "@ground/ui/lib/drawer-rest";
import { watchKeyboard } from "@ground/ui/lib/keyboard";
import { SWIPE_SLOP } from "@ground/ui/lib/swipe";
import {
	type Ref,
	type RefCallback,
	useCallback,
	useRef,
	useSyncExternalStore,
} from "react";

/**
 * Below this width every popover, menu, dialog and sheet opens as a bottom
 * drawer (docs/design/app-ui.md, Drawers and sheets). Tailwind's `md`, so the
 * `max-md:` and `md:` classes split at the same place.
 */
export const PHONE_QUERY = "(max-width: 767px)";

/** Whether the window is phone width right now. */
export const isPhone = (): boolean =>
	typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches;

const subscribe = (change: () => void) => {
	const list = window.matchMedia(PHONE_QUERY);
	list.addEventListener("change", change);
	return () => list.removeEventListener("change", change);
};

/** Whether the window is phone width, following changes. */
export const usePhone = (): boolean =>
	useSyncExternalStore(subscribe, isPhone, () => false);

/** Slide time in ms, the same as the side drawer's. */
const SLIDE_MS = 240;

/** Quick to start, soft to land. */
const SLIDE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/** A drawer that would gain less than this, in px, keeps its height. */
const LEAST_GAIN = 24;

const reducedMotion = () =>
	window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The grabber, `DrawerHandle`. */
const HANDLE = '[data-phone-drawer="handle"]';

/** Fields that take typing, as opposed to check boxes and sliders. */
const TYPING =
	'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"], [type="submit"], [type="file"])';

/** The browser leaves drags on these to their own code: a map, a drag handle. */
const OWN_TOUCH = new Set(["none", "pan-x"]);

/**
 * Whether a touch at `target` belongs to something inside `panel`: a list
 * scrolled away from its top, a slider, a map, or the field being typed in.
 * Then the drawer leaves the whole drag to it.
 */
const ownsDrag = (target: EventTarget | null, panel: HTMLElement): boolean => {
	let node = target instanceof Element ? target : null;
	if (node?.closest(HANDLE)) {
		return false;
	}
	while (node) {
		if (node.scrollTop > 0) {
			return true;
		}
		if (node === panel) {
			return false;
		}
		if (
			node.matches('input[type="range"], [role="slider"]') ||
			(node === document.activeElement && node.matches(TYPING)) ||
			OWN_TOUCH.has(getComputedStyle(node).touchAction)
		) {
			return true;
		}
		node = node.parentElement;
	}
	return false;
};

/** A height the stylesheet works out for the panel, in px. */
const lengthOf = (panel: HTMLElement, name: string): number =>
	Number.parseFloat(getComputedStyle(panel).getPropertyValue(name)) || 0;

const isFull = (panel: HTMLElement): boolean =>
	panel.dataset.phoneSize === "full";

/**
 * Whether the drawer has a second, taller size: it is at that size, or its
 * content fills the usual one. A short menu keeps its own height.
 */
const canGrow = (panel: HTMLElement): boolean => {
	const half = lengthOf(panel, "--drawer-half");
	return (
		isFull(panel) ||
		(panel.offsetHeight >= half - 1 &&
			lengthOf(panel, "--drawer-full") > half + LEAST_GAIN)
	);
};

interface Drag {
	/** The height it can be pulled to, null when it is too short to grow. */
	full: number | null;
	/** The height under which it slides out instead of shrinking. */
	half: number;
	/** How much of the drawer is in sight, in px. */
	height: number;
	/** The height in sight when the finger came down. */
	start: number;
	t: number;
	/** Whether the finger moves the drawer, and no longer only rests on it. */
	taken: boolean;
	vy: number;
	x0: number;
	y: number;
	y0: number;
}

/** Whether a drag is the drawer's: up while it can grow, down always. */
const movesDrawer = (dx: number, dy: number, grows: boolean): boolean =>
	Math.abs(dy) > Math.abs(dx) && (dy >= 0 || grows);

/** Stops the browser from scrolling with this finger too. */
const keepFromBrowser = (event: TouchEvent) => {
	if (event.cancelable) {
		event.preventDefault();
	}
};

/** Notes where the finger is now and how fast it got there. */
const follow = (drag: Drag, y: number) => {
	const now = performance.now();
	if (now > drag.t) {
		// Smoothed, so one jittery reading does not decide a flick.
		drag.vy = 0.6 * ((y - drag.y) / (now - drag.t)) + 0.4 * drag.vy;
	}
	drag.t = now;
	drag.y = y;
	drag.height = Math.min(drag.full ?? drag.half, drag.start - (y - drag.y0));
};

/** Sets a ref of any kind. */
const assign = <T>(ref: Ref<T> | undefined, value: T | null) => {
	if (typeof ref === "function") {
		ref(value);
	} else if (ref) {
		ref.current = value;
	}
};

/**
 * Makes a panel with `data-phone-drawer` behave as a bottom drawer on phones.
 * It opens at its own height, half the screen at most. One with more to show
 * follows a finger up to nearly full height, and every drawer follows it down:
 * to half, then closed through `close`. Its content scrolls at full height, or
 * when the finger starts on a list already scrolled. A tap on the handle
 * switches heights and typing takes the full one. While it is shown the
 * keyboard's height is kept in `--keyboard-inset`, so the drawer sits above it.
 * Returns the ref for the panel, joined with `ref` when the caller passes one.
 */
export function usePhoneDrawer<T extends HTMLElement>(
	close: () => void,
	ref?: Ref<T>
): RefCallback<T> {
	const closeRef = useRef(close);
	closeRef.current = close;
	const detach = useRef<(() => void) | null>(null);

	return useCallback(
		(panel: T | null) => {
			assign(ref, panel);
			detach.current?.();
			detach.current = null;
			if (!panel) {
				return;
			}
			const stopKeyboard = watchKeyboard();
			const handle = panel.querySelector<HTMLButtonElement>(HANDLE);
			let drag: Drag | null = null;
			let settle: number | undefined;

			// The space a flex panel puts after the handle, for the handle to take back.
			panel.style.setProperty(
				"--drawer-row-gap",
				`${Number.parseFloat(getComputedStyle(panel).rowGap) || 0}px`
			);

			/** Turns the handle on and off with the drawer's room to grow. */
			const sync = () => {
				if (handle && panel.dataset.phoneMoving === undefined) {
					handle.disabled = !(isPhone() && canGrow(panel));
					handle.setAttribute("aria-expanded", String(isFull(panel)));
				}
			};

			/** Puts the drawer at a height of its own, `down` px below its place. */
			const place = (height: number, down: number) => {
				panel.dataset.phoneMoving = "";
				panel.style.setProperty("--drawer-height", `${height}px`);
				panel.style.transform = down ? `translateY(${down}px)` : "";
			};

			const transition = (ms: number) => {
				panel.style.transition = ms
					? `transform ${ms}ms ${SLIDE_EASE}, height ${ms}ms ${SLIDE_EASE}`
					: "none";
			};

			/** Gives the height back to the stylesheet. */
			const rest = () => {
				panel.removeAttribute("data-phone-moving");
				panel.style.removeProperty("--drawer-height");
				panel.style.transform = "";
			};

			/** Slides from where the drawer is now to one of its two sizes. */
			const goTo = (size: "full" | "half") => {
				window.clearTimeout(settle);
				const from = panel.offsetHeight;
				const { transform } = panel.style;
				transition(0);
				rest();
				if (size === "full") {
					panel.dataset.phoneSize = "full";
				} else {
					panel.removeAttribute("data-phone-size");
				}
				const to = panel.offsetHeight;
				const ms = reducedMotion() ? 0 : SLIDE_MS;
				if (ms) {
					place(from, 0);
					panel.style.transform = transform;
					// Read, so the slide starts here and not where the drawer ends up.
					panel.getBoundingClientRect();
					transition(ms);
					place(to, 0);
				}
				settle = window.setTimeout(() => {
					transition(0);
					rest();
					// Read, so the height does not slide once more on its way back.
					panel.getBoundingClientRect();
					panel.style.transition = "";
					sync();
				}, ms);
			};

			/** Full height while something is typed, when the drawer has one. */
			const onType = (event: Event) => {
				if (
					isPhone() &&
					!isFull(panel) &&
					event.target instanceof Element &&
					event.target.matches(TYPING) &&
					canGrow(panel)
				) {
					goTo("full");
				}
			};

			const onHandle = () => {
				if (isPhone() && canGrow(panel)) {
					goTo(isFull(panel) ? "half" : "full");
				}
			};

			const onStart = (event: TouchEvent) => {
				if (drag?.taken) {
					return;
				}
				const { 0: touch } = event.touches;
				if (
					!touch ||
					event.touches.length > 1 ||
					!isPhone() ||
					ownsDrag(event.target, panel)
				) {
					drag = null;
					return;
				}
				const height = panel.offsetHeight;
				const grows = canGrow(panel);
				drag = {
					full: grows ? lengthOf(panel, "--drawer-full") : null,
					half: grows ? lengthOf(panel, "--drawer-half") : height,
					height,
					start: height,
					t: performance.now(),
					taken: false,
					vy: 0,
					x0: touch.clientX,
					y: touch.clientY,
					y0: touch.clientY,
				};
			};

			/** Takes hold of the drawer once the finger clearly moves it. */
			const take = (
				from: Drag,
				event: TouchEvent,
				dx: number,
				dy: number
			): boolean => {
				const far = Math.hypot(dx, dy) > SWIPE_SLOP;
				if (!movesDrawer(dx, dy, from.full !== null && !isFull(panel))) {
					if (far) {
						drag = null;
					}
					return false;
				}
				// Before the browser starts to scroll: then it is too late.
				keepFromBrowser(event);
				if (far) {
					from.taken = true;
					window.clearTimeout(settle);
					transition(0);
				}
				return far;
			};

			const onMove = (event: TouchEvent) => {
				const held = drag;
				const { 0: touch } = event.touches;
				if (!(held && touch)) {
					return;
				}
				const dx = touch.clientX - held.x0;
				const dy = touch.clientY - held.y0;
				if (!(held.taken || take(held, event, dx, dy))) {
					return;
				}
				// The drawer moves, not the list inside it or the page.
				keepFromBrowser(event);
				follow(held, touch.clientY);
				place(
					Math.max(held.height, held.half),
					Math.max(0, held.half - held.height)
				);
			};

			/** Slides the rest of the way out from under the finger, then closes. */
			const slideOut = (done: Drag) => {
				transition(reducedMotion() ? 0 : SLIDE_MS);
				const { top } = panel.getBoundingClientRect();
				const down = Math.max(0, done.half - done.height);
				place(done.half, down + Math.max(0, window.innerHeight - top));
				closeRef.current();
			};

			const onEnd = (event: TouchEvent) => {
				const done = drag;
				drag = null;
				if (!done?.taken) {
					return;
				}
				const was = isFull(panel) ? "full" : "half";
				// A finger held still sends no moves: a pause before letting go is no flick.
				const speed = performance.now() - done.t > 80 ? 0 : done.vy;
				const to =
					event.type === "touchcancel" ? was : drawerRest({ ...done, speed });
				if (to === "closed") {
					slideOut(done);
					return;
				}
				if (to !== was) {
					navigator.vibrate?.(8);
				}
				goTo(to);
			};

			const watchSize = new ResizeObserver(sync);
			watchSize.observe(panel);
			sync();
			handle?.addEventListener("click", onHandle);
			panel.addEventListener("click", onType);
			panel.addEventListener("input", onType);
			panel.addEventListener("touchstart", onStart, { passive: true });
			panel.addEventListener("touchmove", onMove, { passive: false });
			panel.addEventListener("touchend", onEnd, { passive: true });
			panel.addEventListener("touchcancel", onEnd, { passive: true });
			detach.current = () => {
				window.clearTimeout(settle);
				watchSize.disconnect();
				handle?.removeEventListener("click", onHandle);
				panel.removeEventListener("click", onType);
				panel.removeEventListener("input", onType);
				panel.removeEventListener("touchstart", onStart);
				panel.removeEventListener("touchmove", onMove);
				panel.removeEventListener("touchend", onEnd);
				panel.removeEventListener("touchcancel", onEnd);
				stopKeyboard();
			};
		},
		[ref]
	);
}
