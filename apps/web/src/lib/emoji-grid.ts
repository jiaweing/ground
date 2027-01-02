/** An emoji in the picker: which grid it is in, and its place there. */
export interface Spot {
	at: number;
	grid: number;
}

/**
 * Where an arrow key goes from `from`, through grids of `counts` emoji, each
 * `columns` wide. Null is up into the search.
 */
export const stepFrom = (
	counts: readonly number[],
	columns: number,
	{ at, grid }: Spot,
	key: string
): Spot | null => {
	const count = counts[grid] ?? 0;
	const before = counts[grid - 1] ?? 0;
	const after = counts[grid + 1] ?? 0;
	const column = at % columns;
	/** Where the last row of a grid starts. */
	const lastRow = (size: number) => size - 1 - ((size - 1) % columns);
	switch (key) {
		case "ArrowLeft":
			if (at > 0) {
				return { at: at - 1, grid };
			}
			return before ? { at: before - 1, grid: grid - 1 } : null;
		case "ArrowRight":
			if (at + 1 < count) {
				return { at: at + 1, grid };
			}
			return after ? { at: 0, grid: grid + 1 } : { at, grid };
		case "ArrowUp":
			if (at >= columns) {
				return { at: at - columns, grid };
			}
			return before
				? {
						at: Math.min(lastRow(before) + column, before - 1),
						grid: grid - 1,
					}
				: null;
		default:
			if (at < lastRow(count)) {
				return { at: Math.min(at + columns, count - 1), grid };
			}
			return after
				? { at: Math.min(column, after - 1), grid: grid + 1 }
				: { at, grid };
	}
};
