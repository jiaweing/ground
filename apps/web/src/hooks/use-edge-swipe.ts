import { isSwipe, SWIPE_SLOP } from "@ground/ui/lib/swipe";
import { useEffect } from "react";

/** How close to the left edge, in px, a swipe that opens the pages starts. */
const EDGE = 24;

/** Below this width the pages live in a drawer (Tailwind's `md`). */
const NARROW = 768;

/**
 * Calls `setOpen(true)` when a finger swipes in from the left edge of a
 * narrow window, while `enabled` (docs/design/app-ui.md, Phone).
 */
export function useEdgeSwipe(
	enabled: boolean,
	setOpen: (open: boolean) => void
): void {
	useEffect(() => {
		if (!enabled) {
			return;
		}
		let start: { x: number; y: number } | null = null;
		const onStart = (event: TouchEvent) => {
			const { 0: touch } = event.touches;
			// Not from under a dialog or a menu, which sit above the page.
			const covered = (event.target as Element | null)?.closest?.(
				'[role="dialog"], [role="menu"], [data-slot="dialog-backdrop"]'
			);
			start =
				touch &&
				!covered &&
				event.touches.length === 1 &&
				touch.clientX <= EDGE &&
				window.innerWidth < NARROW
					? { x: touch.clientX, y: touch.clientY }
					: null;
		};
		const onMove = (event: TouchEvent) => {
			const { 0: touch } = event.touches;
			if (!(start && touch)) {
				return;
			}
			const dx = touch.clientX - start.x;
			const dy = touch.clientY - start.y;
			// A scroll that starts near the edge stays a scroll.
			if (Math.abs(dy) > SWIPE_SLOP && Math.abs(dy) > Math.abs(dx)) {
				start = null;
			} else if (isSwipe(dx, dy, "right")) {
				start = null;
				setOpen(true);
			}
		};
		const onEnd = () => {
			start = null;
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
	}, [enabled, setOpen]);
}
