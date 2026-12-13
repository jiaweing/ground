/** How far a finger travels, in px, before a drag counts as a swipe. */
export const SWIPE_DISTANCE = 60;

/** How far a finger moves, in px, before its direction is read. */
export const SWIPE_SLOP = 8;

/**
 * Whether a finger that moved `dx`, `dy` swiped toward `direction`: far
 * enough, and more across than up or down, so a scroll does not count.
 */
export const isSwipe = (
	dx: number,
	dy: number,
	direction: "left" | "right",
	distance = SWIPE_DISTANCE
): boolean => {
	const along = direction === "left" ? -dx : dx;
	return along >= distance && along > Math.abs(dy) * 1.5;
};
