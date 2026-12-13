"use client";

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

/** A flick this fast, in px per ms, closes the drawer whatever the distance. */
const FLICK = 0.4;

/** Dragged down past this share of its height, the drawer closes on release. */
const CLOSE_SHARE = 0.4;

const reducedMotion = () =>
	window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Whether a touch at `target` belongs to a field, or to a list scrolled away
 * from its top, before it reaches `panel`: then a drag down is theirs.
 */
const ownsDrag = (target: EventTarget | null, panel: HTMLElement): boolean => {
	let node = target instanceof Element ? target : null;
	while (node) {
		if (
			node.scrollTop > 0 ||
			node.matches(
				'input, textarea, select, [contenteditable="true"], [role="slider"]'
			)
		) {
			return true;
		}
		if (node === panel) {
			return false;
		}
		node = node.parentElement;
	}
	return false;
};

interface Drag {
	/** Whether the finger moves down (true), elsewhere (false), or is unread. */
	down: boolean | null;
	offset: number;
	t: number;
	vy: number;
	x0: number;
	y: number;
	y0: number;
}

/** Sets a ref of any kind. */
const assign = <T>(ref: Ref<T> | undefined, value: T | null) => {
	if (typeof ref === "function") {
		ref(value);
	} else if (ref) {
		ref.current = value;
	}
};

/**
 * Makes a panel with `data-phone-drawer` behave as a bottom drawer on phones:
 * it follows a finger dragging it down and calls `close` when let go far
 * enough or flicked, else springs back. While it is shown the keyboard's
 * height is kept in `--keyboard-inset`, so the drawer sits above it. Returns
 * the ref for the panel, joined with `ref` when the caller passes one.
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
			let drag: Drag | null = null;
			let settle: number | undefined;

			const place = (px: number, animate: boolean) => {
				const ms = animate && !reducedMotion() ? SLIDE_MS : 0;
				panel.style.transition = ms
					? `transform ${ms}ms ${SLIDE_EASE}`
					: "none";
				panel.style.transform = px ? `translateY(${px}px)` : "";
				window.clearTimeout(settle);
				settle = window.setTimeout(() => {
					panel.style.transition = "";
				}, ms);
			};

			const onStart = (event: TouchEvent) => {
				const { 0: touch } = event.touches;
				drag =
					touch &&
					event.touches.length === 1 &&
					isPhone() &&
					!ownsDrag(event.target, panel)
						? {
								down: null,
								offset: 0,
								t: performance.now(),
								vy: 0,
								x0: touch.clientX,
								y: touch.clientY,
								y0: touch.clientY,
							}
						: null;
			};

			const onMove = (event: TouchEvent) => {
				const { 0: touch } = event.touches;
				if (!(drag && touch)) {
					return;
				}
				const dx = touch.clientX - drag.x0;
				const dy = touch.clientY - drag.y0;
				if (drag.down === null) {
					if (Math.hypot(dx, dy) <= SWIPE_SLOP) {
						return;
					}
					drag.down = dy > Math.abs(dx);
				}
				if (!drag.down) {
					drag = null;
					return;
				}
				if (event.cancelable) {
					// The drawer moves, not the list inside it or the page.
					event.preventDefault();
				}
				const now = performance.now();
				if (now > drag.t) {
					// Smoothed, so one jittery reading does not decide a flick.
					drag.vy =
						0.6 * ((touch.clientY - drag.y) / (now - drag.t)) + 0.4 * drag.vy;
				}
				drag.t = now;
				drag.y = touch.clientY;
				drag.offset = Math.max(0, dy);
				place(drag.offset, false);
			};

			const onEnd = () => {
				const done = drag;
				drag = null;
				if (!done?.down) {
					return;
				}
				// A finger held still sends no moves: a pause before letting go is no flick.
				const speed = performance.now() - done.t > 80 ? 0 : done.vy;
				const share = done.offset / (panel.offsetHeight || 1);
				if (speed > FLICK || (share > CLOSE_SHARE && speed > -FLICK)) {
					// Slide the rest of the way out from under the finger, then close.
					const { top } = panel.getBoundingClientRect();
					place(done.offset + Math.max(0, window.innerHeight - top), true);
					closeRef.current();
				} else {
					place(0, true);
				}
			};

			panel.addEventListener("touchstart", onStart, { passive: true });
			panel.addEventListener("touchmove", onMove, { passive: false });
			panel.addEventListener("touchend", onEnd, { passive: true });
			panel.addEventListener("touchcancel", onEnd, { passive: true });
			detach.current = () => {
				window.clearTimeout(settle);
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
