/*
 * Tabs that slide on a phone. The content and the mark on the active tab
 * follow the finger, and a tap slides the same way. Places are measured, so
 * tabs may have any width and their bar may scroll to the side.
 *
 * At rest nothing is left on the page: no transform, no clip, no second pane.
 *
 * Markup:
 *   bar    position: relative. Holds the tabs, each with data-tab="<tab>",
 *          and the mark as a direct child (position: absolute). While things
 *          move the bar has data-sliding: show the mark then, and take the
 *          active tab's own background away. Tabs may wrap into more rows:
 *          the mark's CSS is for the first row, the rest is added as margin.
 *          A mark with data-fit also takes the top and height of its tab.
 *   frame  Given to attach(). On phones: touch-action: pan-y pinch-zoom, and
 *          negative side margins with equal padding, so a pane leaves at the
 *          edge of the screen or card. scroll-margin-top: what stays on screen
 *          above the content after a change from a scrolled page.
 *   track  The frame's only child.
 *   panes  Children of the track with data-pane="<tab>". Only the open one is
 *          on the page, and while it moves the one beside it.
 */

const MS = 320;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
/** The sides of the screen belong to the phone's own Back gesture, in px. */
const EDGE = 24;
/** How far a finger moves before its direction is read, in px. */
const SLOP = 8;
/** From this speed a finger that lets go turns the page, in px per ms. */
const FLICK = 0.3;
/** The speed is measured over the last moves of the finger, in ms. */
const RECENT = 100;
/** A finger that stood still this long before it let go is no flick, in ms. */
const PAUSE = 80;
/** At the first and last tab the content moves this much less. */
const GIVE = 4;
/** What a slide sets on the mark. */
const MARK_STYLES = "left width top height margin-top transition".split(" ");
const SCROLLS = /auto|scroll/;
const OWN =
	"input, textarea, select, canvas, iframe, [contenteditable='true'], [role='slider']";

interface Place {
	height: number;
	left: number;
	/** How far the row of this tab is below the first row. */
	row: number;
	top: number;
	width: number;
}

export interface TabSlideParts {
	/**
	 * A list that scrolls to the side under the finger keeps the finger only
	 * while it has more to show that way, such as a sheet with more columns.
	 */
	atEdge?: boolean;
	/** Puts this tab's pane on the page beside the open one; null takes it off. */
	beside: (tab: string | null) => void;
	/** False where a finger on the content has other work; a tap still slides. */
	drag?: () => boolean;
	/** False from tablet width up: a tab then opens at once. */
	enabled: () => boolean;
	mark: () => HTMLElement | null;
	/** Opens `next` and keeps the pane of `old`, both before it returns. */
	open: (next: string, old: string | null) => void;
	tab: () => string;
	tabs: () => readonly string[];
}

const mix = (from: number, to: number, share: number) =>
	from + (to - from) * share;
const px = (value: number) => `${value}px`;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The place between two tabs. */
const between = (from: Place, to: Place, share: number): Place => ({
	height: mix(from.height, to.height, share),
	left: mix(from.left, to.left, share),
	row: mix(from.row, to.row, share),
	top: mix(from.top, to.top, share),
	width: mix(from.width, to.width, share),
});

/** The look of `mark` when it is at `place`. */
const markStyle = (mark: HTMLElement, place: Place) => ({
	left: px(place.left),
	width: px(place.width),
	...("fit" in mark.dataset
		? { height: px(place.height), top: px(place.top) }
		: { marginTop: px(place.row) }),
});

/**
 * Which ways a finger that moves from here belongs to what is under it. What
 * scrolls to the side takes both, or with `atEdge` the ways it has more to show.
 */
function heldBy(from: Element, frame: Element, atEdge: boolean) {
	const held = { left: false, right: false };
	let el: Element | null = from;
	for (; el && el !== frame; el = el.parentElement) {
		const style = getComputedStyle(el);
		if (el.matches(OWN) || style.touchAction === "none") {
			return { left: true, right: true };
		}
		const more = el.scrollWidth - el.clientWidth;
		if (more > 1 && SCROLLS.test(style.overflowX)) {
			held.left ||= !atEdge || el.scrollLeft < more - 1;
			held.right ||= !atEdge || el.scrollLeft > 1;
		}
	}
	return held;
}

export function createTabSlide(parts: TabSlideParts) {
	let frame: HTMLElement | null = null;
	let running: Animation[] = [];
	let lifted = false;
	/** The pane beside the open one while a finger moves it. */
	let next: string | null = null;
	/** A finger moves the content now, so what is under it must not scroll. */
	let taken = false;

	const track = () => frame?.firstElementChild as HTMLElement;
	const width = () => frame?.clientWidth || 1;
	const pane = (tab: string) =>
		[...track().children].find(
			(el): el is HTMLElement => (el as HTMLElement).dataset.pane === tab
		);

	/** Where a tab is inside its bar. */
	function placeOf(tab: string | undefined): Place | null {
		const bar = parts.mark()?.parentElement;
		const first = bar?.querySelector("[data-tab]");
		const el =
			bar && tab !== undefined
				? bar.querySelector(`[data-tab="${CSS.escape(tab)}"]`)
				: null;
		if (!(bar && first && el)) {
			return null;
		}
		const box = bar.getBoundingClientRect();
		const at = el.getBoundingClientRect();
		return {
			height: at.height,
			left: at.left - box.left - bar.clientLeft + bar.scrollLeft,
			row: at.top - first.getBoundingClientRect().top,
			top: at.top - box.top - bar.clientTop,
			width: at.width,
		};
	}

	/** The tab on the side the content is moved away from. */
	function toward(x: number): string | undefined {
		const tabs = parts.tabs();
		return tabs[tabs.indexOf(parts.tab()) - Math.sign(x)];
	}

	/** Where the mark is while the content is moved by `x`. */
	function markAt(x: number): Place | null {
		const here = placeOf(parts.tab());
		if (!here) {
			return null;
		}
		const share = Math.min(1, Math.abs(x) / width());
		const there = placeOf(toward(x));
		if (there) {
			return between(here, there, share);
		}
		// Nothing on that side: the mark is pressed against the end of the bar.
		const less = here.width * share;
		return {
			...here,
			left: here.left + (x < 0 ? less : 0),
			width: here.width - less,
		};
	}

	/** What scrolls the bar to the side, and how far so `place` is in its middle. */
	function inView(place: Place | null) {
		const bar = parts.mark()?.parentElement;
		let box: Element | null | undefined = bar;
		while (
			box &&
			!(
				box.scrollWidth > box.clientWidth + 1 &&
				SCROLLS.test(getComputedStyle(box).overflowX)
			)
		) {
			box = box.parentElement;
		}
		if (!(bar && box && place)) {
			return null;
		}
		const inset =
			box === bar
				? 0
				: bar.getBoundingClientRect().left -
					box.getBoundingClientRect().left +
					box.scrollLeft;
		const left = inset + place.left + (place.width - box.clientWidth) / 2;
		const most = box.scrollWidth - box.clientWidth;
		return { box, left: Math.max(0, Math.min(most, left)) };
	}

	/** What scrolls the page, and how far it is when the content starts on top. */
	function onTop() {
		const root = document.scrollingElement ?? document.documentElement;
		let box = frame?.parentElement ?? root;
		while (
			box !== root &&
			box.parentElement &&
			!(
				box.scrollHeight > box.clientHeight + 1 &&
				SCROLLS.test(getComputedStyle(box).overflowY)
			)
		) {
			box = box.parentElement;
		}
		if (!(frame && box)) {
			return { box: root, top: 0 };
		}
		const above = Number.parseFloat(getComputedStyle(frame).scrollMarginTop);
		const edge = box === root ? 0 : box.getBoundingClientRect().top;
		const top =
			frame.getBoundingClientRect().top - edge + box.scrollTop - (above || 0);
		return { box, top: Math.max(0, top) };
	}

	function park(tab: string, x: number, top: number) {
		const el = pane(tab);
		if (el) {
			el.inert = true;
			el.style.position = "absolute";
			el.style.left = px(x);
			el.style.top = px(top);
			el.style.width = "100%";
		}
	}

	/** A pane that stays on the page while it is closed stays out of reach. */
	function unpark(el: HTMLElement) {
		el.inert = el.dataset.pane !== parts.tab();
		for (const name of ["position", "left", "top", "width"]) {
			el.style.removeProperty(name);
		}
	}

	function lift() {
		lifted = true;
		const bar = parts.mark()?.parentElement;
		if (bar) {
			bar.dataset.sliding = "";
		}
		if (frame) {
			frame.style.overflow = "clip";
			track().style.position = "relative";
		}
	}

	/** Gives the tabs their own look back. */
	function dropBar() {
		dropMark();
		const bar = parts.mark()?.parentElement;
		if (bar) {
			delete bar.dataset.sliding;
		}
	}

	function dropMark() {
		const mark = parts.mark();
		for (const name of MARK_STYLES) {
			mark?.style.removeProperty(name);
		}
	}

	/** Ends a slide at once and leaves the page as it was before. */
	function tidy() {
		const old = running;
		running = [];
		lifted = false;
		next = null;
		for (const animation of old) {
			animation.cancel();
		}
		dropBar();
		if (!frame) {
			return;
		}
		frame.style.removeProperty("overflow");
		frame.style.removeProperty("height");
		const content = track();
		content.style.removeProperty("position");
		content.style.removeProperty("transform");
		for (const el of content.children) {
			unpark(el as HTMLElement);
		}
		parts.beside(null);
	}

	/** Slides from where the content, the mark and the height are to rest. */
	function settle(x: number, from: Place | null, height: number) {
		if (!frame) {
			return;
		}
		const mark = parts.mark();
		const timing = { duration: MS, easing: EASE };
		const { box } = onTop();
		const scroll = box.scrollTop;
		track().style.removeProperty("transform");
		frame.style.removeProperty("height");
		dropMark();
		const end = frame.offsetHeight;
		const to = placeOf(parts.tab());
		const main = track().animate(
			[{ transform: `translateX(${px(x)})` }, { transform: "translateX(0)" }],
			timing
		);
		running = [main];
		if (mark && from && to) {
			running.push(
				mark.animate([markStyle(mark, from), markStyle(mark, to)], timing)
			);
		}
		if (Math.abs(end - height) > 1) {
			running.push(
				frame.animate([{ height: px(height) }, { height: px(end) }], timing)
			);
		}
		// Measured without its height the page was shorter for a moment, which can
		// move it up. It is long again now.
		box.scrollTo({ behavior: "instant", top: scroll });
		const view = inView(to);
		view?.box.scrollTo({ behavior: "smooth", left: view.left });
		main.onfinish = () => {
			if (running[0] === main) {
				tidy();
			}
		};
	}

	/** Opens `tab`. `x` is how far a finger has already moved the content. */
	function to(tab: string, x = 0) {
		const old = parts.tab();
		const tabs = parts.tabs();
		const step = Math.sign(tabs.indexOf(tab) - tabs.indexOf(old));
		if (tab === old) {
			return;
		}
		if (!(step && frame && parts.enabled())) {
			parts.open(tab, null);
			return;
		}
		if (still()) {
			parts.open(tab, null);
			const { box, top } = onTop();
			box.scrollTo({ behavior: "instant", top: Math.min(box.scrollTop, top) });
			return;
		}
		if (!x) {
			tidy();
		}
		const from = markAt(x);
		const height = frame.offsetHeight;
		const was = frame.getBoundingClientRect().top;
		const { box, top } = onTop();
		const scroll = Math.min(box.scrollTop, top);
		lift();
		// Keeps the page as long as it is while one pane takes the other's place.
		frame.style.height = px(height);
		parts.open(tab, old);
		if (parts.tab() !== tab) {
			// Turned down, such as by a question about unsaved changes.
			settle(x, from, height);
			return;
		}
		next = null;
		// The new pane starts on top. The old one keeps its place on the screen.
		box.scrollTo({ behavior: "instant", top: scroll });
		const opened = pane(tab);
		if (opened) {
			unpark(opened);
		}
		park(old, -step * width(), was - frame.getBoundingClientRect().top);
		settle(step * width() + x, from, height);
	}

	function onTouchStart(event: TouchEvent) {
		const [touch] = event.touches;
		const target = event.target as Element;
		taken = false;
		if (
			!(frame && touch && parts.enabled()) ||
			parts.drag?.() === false ||
			event.touches.length > 1 ||
			touch.clientX <= EDGE ||
			touch.clientX >= innerWidth - EDGE
		) {
			return;
		}
		const held = heldBy(target, frame, parts.atEdge === true);
		if (held.left && held.right) {
			return;
		}
		const { clientX: x, clientY: y, identifier } = touch;
		let start = x;
		let moving = false;
		let moved = 0;
		let base = 0;
		/** The frame's own padding, which a pane's height does not have. */
		let pad = 0;
		let recent = [{ at: event.timeStamp, x }];
		let scrolled: number | null = null;
		const stop = new AbortController();
		const quiet = { passive: true, signal: stop.signal };

		const ours = (e: TouchEvent) =>
			[...e.touches].find((each) => each.identifier === identifier);

		const move = (e: TouchEvent) => {
			const finger = ours(e);
			if (!(frame && finger)) {
				stop.abort();
				return;
			}
			const { clientX, clientY } = finger;
			if (!moving) {
				const across = Math.abs(clientX - x);
				const down = Math.abs(clientY - y);
				if (e.touches.length === 1 && Math.max(across, down) < SLOP) {
					return;
				}
				if (
					e.touches.length > 1 ||
					down > across ||
					(clientX < x ? held.left : held.right) ||
					// Held first and then moved: its own code drags it.
					target.closest("[data-dragging]")
				) {
					stop.abort();
					return;
				}
				moving = true;
				taken = true;
				// From where its direction was clear: a busy page gets few moves, and
				// the first may already be a whole flick.
				start = x + Math.sign(clientX - x) * SLOP;
				if (!still()) {
					tidy();
					base = frame.offsetHeight;
					pad = base - track().offsetHeight;
					lift();
				}
			}
			const late = recent.filter(({ at }) => e.timeStamp - at < RECENT);
			recent = [
				...(late.length > 0 ? late : recent.slice(-1)),
				{ at: e.timeStamp, x: clientX },
			];
			// The list under the finger still has more on a side it holds.
			const way = Math.max(
				held.left ? 0 : Number.NEGATIVE_INFINITY,
				Math.min(held.right ? 0 : Number.POSITIVE_INFINITY, clientX - start)
			);
			if (still()) {
				moved = way;
				return;
			}
			const side = way ? (toward(way) ?? null) : next;
			if (side !== next) {
				next = side;
				parts.beside(side);
			}
			// At the first and the last tab it gives way a little.
			moved = side ? way : way / GIVE;
			const share = Math.min(1, Math.abs(moved) / width());
			if (side && way) {
				const { box, top } = onTop();
				park(side, -Math.sign(way) * width(), Math.max(0, box.scrollTop - top));
			}
			track().style.transform = `translateX(${px(moved)})`;
			// A longer pane makes room for itself on the way in.
			const other = side ? pane(side) : undefined;
			const needs = other ? other.offsetTop + other.offsetHeight + pad : 0;
			frame.style.height = px(Math.max(base, mix(base, needs, share)));

			const mark = parts.mark();
			const at = markAt(moved);
			if (mark && at) {
				Object.assign(mark.style, markStyle(mark, at), { transition: "none" });
			}
			const view = inView(placeOf(side ?? undefined));
			if (view) {
				scrolled ??= view.box.scrollLeft;
				view.box.scrollTo({
					behavior: "instant",
					left: mix(scrolled, view.left, share),
				});
			}
		};

		const end = (e: TouchEvent, done: boolean) => {
			// Another finger that lets go ends nothing.
			if (done && ours(e)) {
				return;
			}
			stop.abort();
			if (!(moving && frame)) {
				return;
			}
			const first = recent[0];
			const last = recent[recent.length - 1];
			const speed =
				e.timeStamp - last.at > PAUSE
					? 0
					: (last.x - first.x) / Math.max(1, last.at - first.at);
			const way = Math.sign(moved);
			const goal = way ? toward(moved) : undefined;
			const turns =
				Math.abs(speed) > FLICK
					? Math.sign(speed) === way
					: Math.abs(moved) > width() / 2;
			if (done && goal !== undefined && turns) {
				to(goal, still() ? 0 : moved);
			} else if (!still()) {
				settle(moved, markAt(moved), frame.offsetHeight);
			}
		};

		// On the touched element: it still gets its events when it is replaced.
		const on = target as HTMLElement;
		on.addEventListener("touchmove", move, quiet);
		on.addEventListener("touchend", (e) => end(e, true), quiet);
		on.addEventListener("touchcancel", (e) => end(e, false), quiet);
		// A row that opens its menu on a hold takes the finger over this way.
		frame.addEventListener("touchcancel", (e) => end(e, false), quiet);
	}

	/** Here from the start: one that is added during a touch comes too late. */
	function onTouchMove(event: TouchEvent) {
		if (taken && event.cancelable) {
			event.preventDefault();
		}
	}

	return {
		/** Gives the slide its frame; returns what takes it away again. */
		attach(el: HTMLElement) {
			frame = el;
			el.addEventListener("touchstart", onTouchStart, { passive: true });
			if (parts.atEdge) {
				el.addEventListener("touchmove", onTouchMove, { passive: false });
			}
			return () => {
				el.removeEventListener("touchstart", onTouchStart);
				el.removeEventListener("touchmove", onTouchMove);
				for (const animation of running) {
					animation.onfinish = null;
					animation.cancel();
				}
				running = [];
				// The tabs can stay when their content goes in the middle of a slide.
				dropBar();
				lifted = false;
				next = null;
				frame = null;
			};
		},
		/** Scrolls the bar so the active tab is on it, such as after a reload. */
		show() {
			if (!lifted && parts.enabled()) {
				const view = inView(placeOf(parts.tab()));
				view?.box.scrollTo({ behavior: "instant", left: view.left });
			}
		},
		to: (tab: string) => to(tab),
	};
}
