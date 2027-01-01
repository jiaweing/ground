import { isPhone } from "@ground/ui/hooks/use-phone-drawer";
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
	/** A list that scrolls sideways under the finger has more to this side. */
	held: { left: boolean; right: boolean };
	t: number;
	x: number;
	y: number;
} | null = null;
/** The touch an inner area took already: a month inside a database. */
let taken: Event | null = null;

const cancel = () => {
	swipe = null;
};

/**
 * Which ways a swipe from `target` belongs to what is under the finger, up to
 * `area`: a map, a slider or a field takes both. So does anything that scrolls
 * sideways, unless `atEdge` lets a swipe pass once it has no more to show.
 */
const heldBy = (target: Element, area: Element, atEdge: boolean) => {
	const held = { left: false, right: false };
	let node: Element | null = target;
	while (node) {
		const style = getComputedStyle(node);
		if (node.matches(OWN) || style.touchAction === "none") {
			return { left: true, right: true };
		}
		const more = node.scrollWidth - node.clientWidth;
		if (more > 1 && ["auto", "scroll"].includes(style.overflowX)) {
			held.left ||= !atEdge || node.scrollLeft < more - 1;
			held.right ||= !atEdge || node.scrollLeft > 1;
		}
		if (node === area) {
			break;
		}
		node = node.parentElement;
	}
	return held;
};

/**
 * Handlers that call `onSwipe` with 1 when a finger flicks an area to the left
 * (the next one) and -1 to the right (the one before), on phones only. Always
 * next to buttons or tabs that do the same (docs/design/app-ui.md, Touch).
 */
export function swipeBetween(
	onSwipe: (step: -1 | 1) => void,
	{ atEdge = false }: { atEdge?: boolean } = {}
) {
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
			if (!started.held.left && isSwipe(dx, dy, "left", DISTANCE)) {
				onSwipe(1);
			} else if (!started.held.right && isSwipe(dx, dy, "right", DISTANCE)) {
				onSwipe(-1);
			}
		},
		onTouchStart: (event: TouchEvent) => {
			const { currentTarget: area, nativeEvent, target } = event;
			// A menu opened from here is a child in React, not on the page.
			if (!(target instanceof Element && area.contains(target))) {
				return;
			}
			if (taken === nativeEvent) {
				return;
			}
			taken = nativeEvent;
			swipe = null;
			const { 0: touch } = event.touches;
			if (!touch || event.touches.length > 1 || !isPhone()) {
				return;
			}
			const x = touch.clientX;
			if (x < EDGE || x > window.innerWidth - EDGE) {
				return;
			}
			swipe = {
				area,
				held: heldBy(target, area, atEdge),
				t: performance.now(),
				x,
				y: touch.clientY,
			};
		},
	};
}
