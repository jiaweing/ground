import { isPhone } from "@ground/ui/lib/phone";
import { isSwipe } from "@ground/ui/lib/swipe";
import type { TouchEvent } from "react";

/** A finger that takes longer than this, in ms, reads or drags: no swipe. */
const LONGEST = 500;

/** The system's own back gesture starts this close to a side, in px. */
const EDGE = 24;

/** Farther than `isSwipe` asks, so a scroll that wanders never turns a page. */
const DISTANCE = 70;

const OWN =
	'input, textarea, select, video, audio, iframe, [contenteditable="true"], [role="slider"]';

// One finger swipes one thing at a time, so one swipe is kept for all.
let swipe: {
	area: EventTarget;
	t: number;
	x: number;
	y: number;
} | null = null;

const cancel = () => {
	swipe = null;
};

/**
 * Whether a swipe from `target` belongs to what is under the finger, up to
 * `area`: a map, a slider, a field, and anything that scrolls sideways.
 */
const isHeld = (target: Element, area: Element): boolean => {
	let node: Element | null = target;
	while (node) {
		const style = getComputedStyle(node);
		if (
			node.matches(OWN) ||
			style.touchAction === "none" ||
			(node.scrollWidth - node.clientWidth > 1 &&
				["auto", "scroll"].includes(style.overflowX))
		) {
			return true;
		}
		if (node === area) {
			break;
		}
		node = node.parentElement;
	}
	return false;
};

/**
 * Handlers that call `onSwipe` with 1 when a finger flicks an area to the left
 * (the next one) and -1 to the right (the one before), on phones only. Always
 * next to buttons that do the same. What has tabs slides under the finger
 * instead: `useTabSlide` (docs/design/app-ui.md, Touch).
 */
export function swipeBetween(onSwipe: (step: -1 | 1) => void) {
	return {
		onTouchCancel: cancel,
		onTouchEnd: (event: TouchEvent) => {
			const started = swipe;
			const { 0: touch } = event.changedTouches;
			if (!(started && touch) || started.area !== event.currentTarget) {
				return;
			}
			swipe = null;
			const dx = touch.clientX - started.x;
			const dy = touch.clientY - started.y;
			if (performance.now() - started.t > LONGEST) {
				return;
			}
			if (isSwipe(dx, dy, "left", DISTANCE)) {
				onSwipe(1);
			} else if (isSwipe(dx, dy, "right", DISTANCE)) {
				onSwipe(-1);
			}
		},
		onTouchStart: (event: TouchEvent) => {
			const { currentTarget: area, target } = event;
			// A menu opened from here is a child in React, not on the page.
			if (!(target instanceof Element && area.contains(target))) {
				return;
			}
			swipe = null;
			const { 0: touch } = event.touches;
			if (!touch || event.touches.length > 1 || !isPhone()) {
				return;
			}
			const x = touch.clientX;
			if (x < EDGE || x > window.innerWidth - EDGE || isHeld(target, area)) {
				return;
			}
			swipe = {
				area,
				t: performance.now(),
				x,
				y: touch.clientY,
			};
		},
	};
}
