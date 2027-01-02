"use client";

import { useLayer } from "@ground/ui/hooks/use-layer";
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
 * A side drawer for tablet-width windows (docs/design/app-ui.md, Drawers and
 * sheets); on phones sheets open as bottom drawers instead. It floats as a
 * card running top to bottom on its side, one gap from the edges. `header`
 * and `footer` stay pinned while the body scrolls inside it.
 *
 * It slides fully in and out. Esc, a tap on the scrim or a swipe toward its
 * edge closes it, and the panel follows the finger.
 */
export function Drawer({
	children,
	className,
	footer,
	header,
	label,
	onClose,
	open,
	side = "left",
}: {
	children: ReactNode;
	className?: string;
	footer?: ReactNode;
	header?: ReactNode;
	label: string;
	onClose: () => void;
	open: boolean;
	side?: "left" | "right";
}) {
	const panel = useRef<HTMLDivElement>(null);
	const scrim = useRef<HTMLButtonElement>(null);
	// Mounted while open and while sliding out.
	const [shown, setShown] = useState(open);
	const offset = useRef(0);
	const drag = useRef<Drag | null>(null);
	const hideTimer = useRef<number | undefined>(undefined);
	const toward = side === "left" ? -1 : 1;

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

	// Each opening starts out of sight.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs per opening
	useLayoutEffect(() => {
		if (!(open && shown)) {
			return;
		}
		window.clearTimeout(hideTimer.current);
		place(hidden(), false);
		panel.current?.getBoundingClientRect();
		place(0, true);
	}, [open, shown]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: runs per closing
	useEffect(() => {
		if (!open && shown) {
			slideAway();
		}
	}, [open]);

	useEffect(() => () => window.clearTimeout(hideTimer.current), []);

	useLayer(open, onClose);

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
					"top-[calc(var(--drawer-gap)+env(safe-area-inset-top))] bottom-[calc(var(--drawer-gap)+env(safe-area-inset-bottom))] w-[min(85vw,320px)] rounded-(--drawer-radius) bg-popover",
					side === "left"
						? "left-[calc(var(--drawer-gap)+env(safe-area-inset-left))]"
						: "right-[calc(var(--drawer-gap)+env(safe-area-inset-right))]",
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
