import type { MouseEvent, PointerEvent } from "react";

/** How long a finger rests, in ms, before the menu opens. */
const HOLD = 500;

/** How far a finger moves, in px, before the press counts as a scroll. */
const SLOP = 8;

/** How long after the menu opens, in ms, a click is the finger lifting. */
const LIFT = 700;

// One finger presses one thing at a time, so one press is kept for all.
let press: {
	timer: ReturnType<typeof setTimeout>;
	x: number;
	y: number;
} | null = null;
let heldAt = 0;

const cancel = () => {
	if (press) {
		clearTimeout(press.timer);
		press = null;
	}
};

/**
 * Handlers that call `onHold` with the finger's point when it rests on an
 * element: the right-click of a phone. iOS fires no contextmenu event for a
 * long press; Android does, and its own event wins.
 */
export function longPress(onHold: (x: number, y: number) => void) {
	return {
		onClickCapture: (event: MouseEvent) => {
			if (Date.now() - heldAt < LIFT) {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		onContextMenuCapture: cancel,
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
					heldAt = Date.now();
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
