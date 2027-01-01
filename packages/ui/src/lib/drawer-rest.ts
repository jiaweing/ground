/** A flick this fast, in px per ms, decides where the drawer goes by itself. */
const FLICK = 0.4;

/** Dragged down past this share of its height, the drawer closes on release. */
const CLOSE_SHARE = 0.4;

/** Where a phone drawer rests: gone, at its usual height, or pulled up. */
export type DrawerRest = "closed" | "full" | "half";

/**
 * Where a phone drawer goes when the finger lets go with `height` px of it in
 * sight, moving down at `speed` px per ms (up is negative). `half` is its usual
 * height and `full` the height it can be pulled to, null for a drawer too short
 * to grow. A flick goes one way at once; a slow drag goes to the nearest.
 */
export const drawerRest = ({
	full,
	half,
	height,
	speed,
}: {
	full: number | null;
	half: number;
	height: number;
	speed: number;
}): DrawerRest => {
	const raised = full !== null && height > half;
	if (speed > FLICK) {
		return raised ? "half" : "closed";
	}
	if (speed < -FLICK) {
		return raised ? "full" : "half";
	}
	if (height < half * (1 - CLOSE_SHARE)) {
		return "closed";
	}
	return raised && height > (half + full) / 2 ? "full" : "half";
};
