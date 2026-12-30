/**
 * Dragging with a mouse, a pen or a finger. A mouse drags as soon as it
 * moves; a finger rests first, so a swipe still scrolls. Near an edge the
 * area scrolls by itself, Escape puts everything back, and the click that
 * ends a drag opens nothing.
 */

export interface Point {
	x: number;
	y: number;
}

export interface DragHandlers<T> {
	/** The drag is over: at a point, or null when it was called off. */
	end: (item: T, at: Point | null) => void;
	/** The pointer moved, or the page moved under it. */
	move: (item: T, at: Point) => void;
	/** What a press on this element drags, or null. */
	pick: (target: Element) => T | null;
	start: (item: T, from: Point) => void;
}

/** How far a mouse moves, in px, before a press is a drag. */
const MOUSE_SLOP = 4;
/** How long a finger rests, in ms, before it holds something. */
const HOLD = 350;
/** How far a finger moves, in px, before the press is a scroll. */
const TOUCH_SLOP = 8;
/** How close to an edge, in px, the area starts to scroll. */
const EDGE = 44;
/** The fastest it scrolls, in px per frame. */
const SPEED = 14;
/** How long, in ms, the click that ends a drag may take to come. */
const LATE_CLICK = 80;

const SCROLLS = /auto|scroll/;

/** How much to scroll one way for a pointer between two edges. */
const push = (at: number, low: number, high: number): number => {
	if (high - low < EDGE * 3) {
		return 0;
	}
	if (at < low + EDGE) {
		return -Math.min(1, (low + EDGE - at) / EDGE) * SPEED;
	}
	return at > high - EDGE ? Math.min(1, (at - high + EDGE) / EDGE) * SPEED : 0;
};

/** Scrolls what lies under the pointer when it is near an edge of it. */
const scrollEdges = ({ x, y }: Point): boolean => {
	let moved = false;
	let box = document.elementFromPoint(x, y);
	while (box) {
		const style = getComputedStyle(box);
		const rect = box.getBoundingClientRect();
		const { scrollLeft, scrollTop } = box;
		if (SCROLLS.test(style.overflowX) && box.scrollWidth > box.clientWidth) {
			box.scrollLeft += push(
				x,
				Math.max(0, rect.left),
				Math.min(window.innerWidth, rect.right)
			);
		}
		if (SCROLLS.test(style.overflowY) && box.scrollHeight > box.clientHeight) {
			box.scrollTop += push(
				y,
				Math.max(0, rect.top),
				Math.min(window.innerHeight, rect.bottom)
			);
		}
		moved ||= box.scrollLeft !== scrollLeft || box.scrollTop !== scrollTop;
		box = box.parentElement;
	}
	return moved;
};

const swallowClick = () => {
	const stop = (event: MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
	};
	window.addEventListener("click", stop, { capture: true, once: true });
	setTimeout(
		() => window.removeEventListener("click", stop, { capture: true }),
		LATE_CLICK
	);
};

/** Watches an element for drags; returns what stops that. */
export const watchDrags = <T>(
	area: HTMLElement,
	on: DragHandlers<T>
): (() => void) => {
	let press: {
		at: Point;
		frame: number;
		from: Point;
		held: boolean;
		id: number;
		item: T;
		timer: ReturnType<typeof setTimeout> | null;
		touch: boolean;
	} | null = null;

	const drop = (at: Point | null) => {
		const was = press;
		press = null;
		if (!was) {
			return;
		}
		if (was.timer) {
			clearTimeout(was.timer);
		}
		window.removeEventListener("pointermove", onMove);
		window.removeEventListener("pointerup", onUp);
		window.removeEventListener("pointercancel", onCancel);
		window.removeEventListener("keydown", onKey, { capture: true });
		if (was.held) {
			cancelAnimationFrame(was.frame);
			swallowClick();
			on.end(was.item, at);
		}
	};

	const step = () => {
		if (press?.held) {
			if (scrollEdges(press.at)) {
				on.move(press.item, press.at);
			}
			press.frame = requestAnimationFrame(step);
		}
	};

	const hold = () => {
		if (press) {
			press.held = true;
			on.start(press.item, press.from);
			on.move(press.item, press.at);
			press.frame = requestAnimationFrame(step);
		}
	};

	const onMove = (event: PointerEvent) => {
		if (!press || event.pointerId !== press.id) {
			return;
		}
		press.at = { x: event.clientX, y: event.clientY };
		if (press.held) {
			on.move(press.item, press.at);
			return;
		}
		const far = Math.hypot(
			press.at.x - press.from.x,
			press.at.y - press.from.y
		);
		if (press.touch && far > TOUCH_SLOP) {
			drop(null);
		} else if (!press.touch && far > MOUSE_SLOP) {
			hold();
		}
	};
	const onUp = (event: PointerEvent) => {
		if (event.pointerId === press?.id) {
			drop({ x: event.clientX, y: event.clientY });
		}
	};
	const onCancel = (event: PointerEvent) => {
		if (event.pointerId === press?.id) {
			drop(null);
		}
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key === "Escape" && press?.held) {
			event.preventDefault();
			event.stopPropagation();
			drop(null);
		}
	};

	const onDown = (event: PointerEvent) => {
		if (!event.isPrimary || event.button !== 0 || press) {
			return;
		}
		const item = on.pick(event.target as Element);
		if (item === null) {
			return;
		}
		const touch = event.pointerType === "touch";
		const at = { x: event.clientX, y: event.clientY };
		press = {
			at,
			frame: 0,
			from: at,
			held: false,
			id: event.pointerId,
			item,
			timer: touch ? setTimeout(hold, HOLD) : null,
			touch,
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onCancel);
		window.addEventListener("keydown", onKey, { capture: true });
	};
	// Once a finger holds something, its moves are not a scroll. The listener
	// is here from the start: one added during a touch comes too late.
	const onTouchMove = (event: TouchEvent) => {
		if (press?.held && event.cancelable) {
			event.preventDefault();
		}
	};
	const onMenu = (event: Event) => {
		if (press?.touch) {
			event.preventDefault();
		}
	};
	// Pictures and links would start the browser's own drag.
	const onNative = (event: Event) => {
		if (press) {
			event.preventDefault();
		}
	};
	area.addEventListener("pointerdown", onDown);
	area.addEventListener("touchmove", onTouchMove, { passive: false });
	area.addEventListener("contextmenu", onMenu);
	area.addEventListener("dragstart", onNative);
	return () => {
		drop(null);
		area.removeEventListener("pointerdown", onDown);
		area.removeEventListener("touchmove", onTouchMove);
		area.removeEventListener("contextmenu", onMenu);
		area.removeEventListener("dragstart", onNative);
	};
};
