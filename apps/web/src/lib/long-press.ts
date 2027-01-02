import type { PointerEvent } from "react";

/** How long a finger rests, in ms, before the menu opens. */
const HOLD = 500;

/** How far a finger moves, in px, before the press counts as a scroll. */
const SLOP = 8;

// One finger presses one thing at a time, so one press is kept for all.
let press: {
	timer: ReturnType<typeof setTimeout>;
	x: number;
	y: number;
} | null = null;

const cancel = () => {
	if (press) {
		clearTimeout(press.timer);
		press = null;
	}
};

/**
 * The menu opened under a finger that still rests: on phones its items can lie
 * right there. Lifting that finger presses nothing, neither the row nor an item.
 */
const ignoreLift = () => {
	const options = { capture: true, passive: false };
	const lift = (event: TouchEvent) => {
		if (event.cancelable) {
			event.preventDefault();
		}
		if (event.touches.length === 0) {
			window.removeEventListener("touchend", lift, options);
			window.removeEventListener("touchcancel", lift, options);
		}
	};
	window.addEventListener("touchend", lift, options);
	window.addEventListener("touchcancel", lift, options);
};

/**
 * Handlers that call `onHold` with the finger's point when it rests on an
 * element: the right-click of a phone. iOS fires no contextmenu event for a
 * long press; Android does, and its own event wins.
 */
export function longPress(onHold: (x: number, y: number) => void) {
	return {
		onContextMenuCapture: () => {
			if (press) {
				ignoreLift();
			}
			cancel();
		},
		onPointerCancel: cancel,
		onPointerDown: (event: PointerEvent) => {
			cancel();
			if (event.pointerType !== "touch") {
				return;
			}
			const x = event.clientX;
			const y = event.clientY;
			press = {
				timer: setTimeout(() => {
					press = null;
					ignoreLift();
					onHold(x, y);
				}, HOLD),
				x,
				y,
			};
		},
		onPointerMove: (event: PointerEvent) => {
			if (
				press &&
				Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP
			) {
				cancel();
			}
		},
		onPointerUp: cancel,
	};
}

/** Keeps a long press from selecting the row's text or opening the system's callout. */
export const LONG_PRESS_CLASS =
	"pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]";
