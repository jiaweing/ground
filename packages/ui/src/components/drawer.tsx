"use client";

import { SWIPE_SLOP } from "@ground/ui/lib/swipe";
import { cn } from "@ground/ui/lib/utils";
import {
	type ReactNode,
	type TouchEvent,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

/** Slide time in ms, in and out (docs/design/app-ui.md, Drawers and sheets). */
const SLIDE_MS = 240;

/** The drawer's slide curve: quick to start, soft to land. */
const SLIDE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/** A flick this fast, in px per ms, opens or closes whatever the distance. */
const FLICK = 0.4;

/** How close to the edge, in px, a swipe that opens the drawer starts. */
const EDGE = 24;

/** Below this width an edge swipe opens the drawer (Tailwind's `md`). */
const NARROW = 768;

/** A finger on the move: where it started, and its last two readings. */
interface Drag {
	/** Whether it moves across (true), up or down (false), or is unread. */
	across: boolean | null;
	t: number;
	vx: number;
	x: number;
	x0: number;
	y0: number;
}

const startDrag = (x: number, y: number): Drag => ({
	across: null,
	t: performance.now(),
	vx: 0,
	x,
	x0: x,
	y0: y,
});

/** Records a new finger position and returns how far it moved in all. */
const moveDrag = (drag: Drag, x: number, y: number) => {
	const dx = x - drag.x0;
	const dy = y - drag.y0;
	if (drag.across === null && Math.hypot(dx, dy) > SWIPE_SLOP) {
		drag.across = Math.abs(dx) > Math.abs(dy);
	}
	const now = performance.now();
	if (now > drag.t) {
		// Smoothed, so one jittery reading at the end does not decide a flick.
		drag.vx = 0.6 * ((x - drag.x) / (now - drag.t)) + 0.4 * drag.vx;
	}
	drag.t = now;
	drag.x = x;
	return dx;
};

/**
 * The finger's speed as it lifts, in px per ms. A finger held still sends no
 * moves, so a pause before letting go counts as no flick at all.
 */
const releaseSpeed = (drag: Drag) =>
	performance.now() - drag.t > 80 ? 0 : drag.vx;

const reducedMotion = () =>
	typeof window !== "undefined" &&
	window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A side drawer for phones and narrow windows (docs/design/app-ui.md,
 * Drawers and sheets). By default it floats as a card running top to bottom
 * on its side, one gap from the edges; `docked` fixes it to its edge at full
 * height instead, like a sidebar pulled out. `header` and `footer` stay pinned
 * while the body scrolls inside it.
 *
 * It slides fully in and out. Esc, a tap on the scrim or a swipe toward its
 * edge closes it, and the panel follows the finger. With `onOpen`, a swipe in
 * from that edge of a narrow window pulls it out the same way.
 */
export function Drawer({
	children,
	className,
	docked = false,
	footer,
	header,
	label,
	onClose,
	onOpen,
	open,
	side = "left",
}: {
	children: ReactNode;
	className?: string;
	docked?: boolean;
	footer?: ReactNode;
	header?: ReactNode;
	label: string;
	onClose: () => void;
	onOpen?: () => void;
	open: boolean;
	side?: "left" | "right";
}) {
	const panel = useRef<HTMLDivElement>(null);
	const scrim = useRef<HTMLButtonElement>(null);
	// Mounted while open, while sliding out, and while an edge swipe pulls it.
	const [shown, setShown] = useState(open);
	const offset = useRef(0);
	const drag = useRef<Drag | null>(null);
	// An edge swipe in progress: the drawer is out but not yet open.
	const pulling = useRef<boolean>(false);
	const hideTimer = useRef<number | undefined>(undefined);
	const toward = side === "left" ? -1 : 1;
	// Callers pass a new onOpen on every render; the edge listener reads it here.
	const openRef = useRef(onOpen);
	openRef.current = onOpen;
	const canPull = Boolean(onOpen);

	/** The offset, in px, that puts the whole panel past its edge. */
	const hidden = () => {
		const node = panel.current;
		if (!node) {
			return 0;
		}
		// Layout boxes, not the live one, so a slide under way does not count.
		return side === "left"
			? -(node.offsetLeft + node.offsetWidth)
			: window.innerWidth - node.offsetLeft;
	};

	/** Moves the panel `px` from its open place and shades the scrim to match. */
	const place = (px: number, animate: boolean) => {
		offset.current = px;
		const ms = animate && !reducedMotion() ? SLIDE_MS : 0;
		const transition = ms ? `${ms}ms ${SLIDE_EASE}` : "none";
		const node = panel.current;
		if (node) {
			node.style.transition = ms ? `transform ${transition}` : "none";
			node.style.transform = px ? `translateX(${px}px)` : "";
		}
		const shade = scrim.current;
		if (shade) {
			const far = Math.abs(hidden()) || 1;
			shade.style.transition = ms ? `opacity ${transition}` : "none";
			shade.style.opacity = String(Math.max(0, 1 - Math.abs(px) / far));
		}
	};

	/** Slides out of sight, then unmounts. */
	const slideAway = () => {
		place(hidden(), true);
		window.clearTimeout(hideTimer.current);
		hideTimer.current = window.setTimeout(
			() => setShown(false),
			reducedMotion() ? 0 : SLIDE_MS
		);
	};

	if (open && !shown) {
		setShown(true);
	}

	// Each opening starts out of sight, unless a finger already pulled it out.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs per opening
	useLayoutEffect(() => {
		if (!(open && shown)) {
			return;
		}
		window.clearTimeout(hideTimer.current);
		if (!pulling.current) {
			place(hidden(), false);
			panel.current?.getBoundingClientRect();
		}
		pulling.current = false;
		place(0, true);
	}, [open, shown]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs per closing
	useEffect(() => {
		if (!open && shown && !pulling.current) {
			slideAway();
		}
	}, [open]);

	useEffect(() => () => window.clearTimeout(hideTimer.current), []);

	// Focus moves to the drawer once, when it opens. Callers pass a new onClose
	// on every render, so focusing in the effect below would pull the caret out
	// of a field inside the drawer after each keystroke.
	useEffect(() => {
		if (open) {
			panel.current?.focus({ preventScroll: true });
		}
	}, [open]);

	useEffect(() => {
		if (!open) {
			return;
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				onClose();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open, onClose]);

	// A swipe in from the edge pulls the closed drawer out under the finger.
	// biome-ignore lint/correctness/useExhaustiveDependencies: listeners per state
	useEffect(() => {
		if (!canPull || open) {
			return;
		}
		let edge: Drag | null = null;
		const onStart = (event: globalThis.TouchEvent) => {
			const { 0: touch } = event.touches;
			// Not from under a dialog or a menu, which sit above the page.
			const covered = (event.target as Element | null)?.closest?.(
				'[role="dialog"], [role="menu"], [data-slot="dialog-backdrop"]'
			);
			const fromEdge =
				touch &&
				(side === "left"
					? touch.clientX <= EDGE
					: touch.clientX >= window.innerWidth - EDGE);
			edge =
				touch &&
				fromEdge &&
				!covered &&
				event.touches.length === 1 &&
				window.innerWidth < NARROW
					? startDrag(touch.clientX, touch.clientY)
					: null;
		};
		const onMove = (event: globalThis.TouchEvent) => {
			const { 0: touch } = event.touches;
			if (!(edge && touch)) {
				return;
			}
			const dx = moveDrag(edge, touch.clientX, touch.clientY);
			if (edge.across === false) {
				// A scroll that starts near the edge stays a scroll.
				edge = null;
				return;
			}
			if (!edge.across) {
				return;
			}
			if (!pulling.current) {
				pulling.current = true;
				window.clearTimeout(hideTimer.current);
				setShown(true);
				return;
			}
			const far = hidden();
			place(
				side === "left" ? Math.min(0, far + dx) : Math.max(0, far + dx),
				false
			);
		};
		const onEnd = () => {
			const done = edge;
			edge = null;
			if (!(done && pulling.current)) {
				return;
			}
			const far = Math.abs(hidden()) || 1;
			const out = 1 - Math.abs(offset.current) / far;
			const flick = releaseSpeed(done) * -toward;
			if (flick > FLICK || (out > 0.4 && flick > -FLICK)) {
				openRef.current?.();
			} else {
				pulling.current = false;
				slideAway();
			}
		};
		window.addEventListener("touchstart", onStart, { passive: true });
		window.addEventListener("touchmove", onMove, { passive: true });
		window.addEventListener("touchend", onEnd, { passive: true });
		window.addEventListener("touchcancel", onEnd, { passive: true });
		return () => {
			window.removeEventListener("touchstart", onStart);
			window.removeEventListener("touchmove", onMove);
			window.removeEventListener("touchend", onEnd);
			window.removeEventListener("touchcancel", onEnd);
		};
	}, [canPull, open, side]);

	// Mounted by an edge swipe: start out of sight, then follow the finger.
	// biome-ignore lint/correctness/useExhaustiveDependencies: on mount only
	useLayoutEffect(() => {
		if (shown && pulling.current && !open) {
			place(hidden(), false);
		}
	}, [shown]);

	// A finger dragging the open drawer back toward its edge.
	const swipe = {
		onTouchEnd: () => {
			const done = drag.current;
			drag.current = null;
			if (!done?.across) {
				return;
			}
			const far = Math.abs(hidden()) || 1;
			const gone = Math.abs(offset.current) / far;
			const flick = releaseSpeed(done) * toward;
			if (flick > FLICK || (gone > 0.4 && flick > -FLICK)) {
				onClose();
			} else {
				place(0, true);
			}
		},
		onTouchMove: (event: TouchEvent) => {
			const start = drag.current;
			const { 0: touch } = event.changedTouches;
			if (!(start && touch)) {
				return;
			}
			const dx = moveDrag(start, touch.clientX, touch.clientY);
			if (start.across) {
				place(side === "left" ? Math.min(0, dx) : Math.max(0, dx), false);
			}
		},
		onTouchStart: (event: TouchEvent) => {
			const { 0: touch } = event.touches;
			// A menu or dialog opened from the drawer sits outside it in the page
			// but inside it for React's events; a swipe there is its own.
			const inside = event.currentTarget.contains(event.target as Node);
			drag.current =
				open && touch && inside && event.touches.length === 1
					? startDrag(touch.clientX, touch.clientY)
					: null;
		},
	};

	if (!shown) {
		return null;
	}
	return (
		<div
			className={cn(
				"fixed inset-0 z-50 touch-pan-y",
				!open && "pointer-events-none"
			)}
			data-docked={docked ? "" : undefined}
			data-slot="drawer"
			data-state={open ? "open" : "closed"}
			onTouchCancel={swipe.onTouchEnd}
			onTouchEnd={swipe.onTouchEnd}
			onTouchMove={swipe.onTouchMove}
			onTouchStart={swipe.onTouchStart}
		>
			<button
				aria-label="Close"
				className="absolute inset-0 bg-foreground/30 opacity-0 dark:bg-black/50"
				onClick={onClose}
				ref={scrim}
				tabIndex={-1}
				type="button"
			/>
			<div
				aria-label={label}
				aria-modal="true"
				className={cn(
					"absolute grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden text-popover-foreground shadow-float outline-none will-change-transform",
					docked
						? [
								"inset-y-0 bg-sidebar pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]",
								side === "left"
									? "left-0 w-[calc(min(85vw,320px)+env(safe-area-inset-left))] rounded-r-(--drawer-radius) pl-[env(safe-area-inset-left)]"
									: "right-0 w-[calc(min(85vw,320px)+env(safe-area-inset-right))] rounded-l-(--drawer-radius) pr-[env(safe-area-inset-right)]",
							]
						: [
								"top-[calc(var(--drawer-gap)+env(safe-area-inset-top))] bottom-[calc(var(--drawer-gap)+env(safe-area-inset-bottom))] w-[min(85vw,320px)] rounded-(--drawer-radius) bg-popover",
								side === "left"
									? "left-[calc(var(--drawer-gap)+env(safe-area-inset-left))]"
									: "right-[calc(var(--drawer-gap)+env(safe-area-inset-right))]",
							],
					className
				)}
				ref={panel}
				role="dialog"
				tabIndex={-1}
			>
				<div>{header}</div>
				<div className="overflow-y-auto overscroll-contain">{children}</div>
				<div>{footer}</div>
			</div>
		</div>
	);
}
