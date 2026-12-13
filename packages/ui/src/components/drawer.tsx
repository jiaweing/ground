"use client";

import { isSwipe, SWIPE_SLOP } from "@ground/ui/lib/swipe";
import { cn } from "@ground/ui/lib/utils";
import {
	type ReactNode,
	type RefObject,
	type TouchEvent,
	useEffect,
	useRef,
} from "react";

/**
 * Lets a finger drag the drawer back toward its edge: the panel follows the
 * finger, and a swipe far enough closes it; a shorter one lets it spring back.
 */
function useSwipeToClose(
	panel: RefObject<HTMLDivElement | null>,
	side: "left" | "right",
	onClose: () => void
) {
	const drag = useRef<{
		across: boolean | null;
		x: number;
		y: number;
	} | null>(null);
	const place = (offset: number, animate: boolean) => {
		const node = panel.current;
		if (node) {
			node.style.transition = animate ? "transform 150ms ease-out" : "none";
			node.style.transform = offset ? `translateX(${offset}px)` : "";
		}
	};
	const moved = (event: TouchEvent) => {
		const start = drag.current;
		const { 0: touch } = event.changedTouches;
		return start && touch
			? { dx: touch.clientX - start.x, dy: touch.clientY - start.y }
			: null;
	};
	return {
		onTouchEnd: (event: TouchEvent) => {
			const move = moved(event);
			const across = drag.current?.across;
			drag.current = null;
			if (!(move && across)) {
				return;
			}
			if (isSwipe(move.dx, move.dy, side)) {
				onClose();
			} else {
				place(0, true);
			}
		},
		onTouchMove: (event: TouchEvent) => {
			const start = drag.current;
			const move = moved(event);
			if (!(start && move)) {
				return;
			}
			if (start.across === null && Math.hypot(move.dx, move.dy) > SWIPE_SLOP) {
				start.across = Math.abs(move.dx) > Math.abs(move.dy);
			}
			if (start.across) {
				place(
					side === "left" ? Math.min(0, move.dx) : Math.max(0, move.dx),
					false
				);
			}
		},
		onTouchStart: (event: TouchEvent) => {
			const { 0: touch } = event.touches;
			// A menu or dialog opened from the drawer sits outside it in the page
			// but inside it for React's events; a swipe there is its own.
			const inside = event.currentTarget.contains(event.target as Node);
			drag.current =
				touch && inside && event.touches.length === 1
					? { across: null, x: touch.clientX, y: touch.clientY }
					: null;
		},
	};
}

/**
 * A side drawer for phones and narrow windows (docs/design/app-ui.md,
 * Drawers and sheets). It floats as a card running top to bottom on its side,
 * one gap from the edges; `header` and `footer` stay pinned while the body
 * scrolls inside it. Esc, a tap on the scrim or a swipe toward its edge
 * closes it.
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
	const swipe = useSwipeToClose(panel, side, onClose);
	// Focus moves to the drawer once, when it opens. Callers pass a new onClose
	// on every render, so focusing in the effect below would pull the caret out
	// of a field inside the drawer after each keystroke.
	useEffect(() => {
		if (open) {
			panel.current?.focus();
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
	if (!open) {
		return null;
	}
	return (
		<div
			className="fixed inset-0 z-50 touch-pan-y"
			data-slot="drawer"
			onTouchCancel={swipe.onTouchEnd}
			onTouchEnd={swipe.onTouchEnd}
			onTouchMove={swipe.onTouchMove}
			onTouchStart={swipe.onTouchStart}
		>
			<button
				aria-label="Close"
				className="fade-in-0 absolute inset-0 animate-in bg-foreground/30 duration-150 dark:bg-black/50"
				onClick={onClose}
				tabIndex={-1}
				type="button"
			/>
			<div
				aria-label={label}
				aria-modal="true"
				className={cn(
					"absolute top-[calc(var(--drawer-gap)+env(safe-area-inset-top))] bottom-[calc(var(--drawer-gap)+env(safe-area-inset-bottom))] grid w-[min(85vw,320px)] animate-in grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-(--drawer-radius) bg-popover text-popover-foreground shadow-float outline-none duration-150 ease-out",
					side === "left"
						? "slide-in-from-left-4 left-[calc(var(--drawer-gap)+env(safe-area-inset-left))]"
						: "slide-in-from-right-4 right-[calc(var(--drawer-gap)+env(safe-area-inset-right))]",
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
