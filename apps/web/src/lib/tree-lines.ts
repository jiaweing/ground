import type { Line } from "@/lib/page-rows";

/** How far each level of the tree steps in, in px. */
export const INDENT = 18;

/** Where a row's chevron starts. */
export const chevronLeft = (depth: number): number => 4 + depth * INDENT;

/** Where a row's icon or title starts, after the 20 px chevron and the gap. */
export const titleLeft = (depth: number): number => chevronLeft(depth) + 28;

/** The turn of a branch into its row. */
const RADIUS = 8;

/** From the middle of a row to where its own branch starts, clear of the chevron. */
const CLEAR = 14;

/** The branch to a row at `depth` hangs from the middle of the chevron above it. */
const trunkX = (depth: number): number => chevronLeft(depth - 1) + 10;

/** Where the branch under row `index` starts. */
const below = (index: number, height: number): number =>
	(index + 1) * height - Math.max(0, height / 2 - CLEAR);

/** A branch from `top` down and around into row `index`: up to its chevron, or to its title without one. */
const turn = (
	line: Line,
	index: number,
	height: number,
	top: number
): string => {
	const x = trunkX(line.depth);
	const y = (index + 0.5) * height;
	const end = line.chevron
		? chevronLeft(line.depth) + 1
		: titleLeft(line.depth) - 5;
	return `M${x} ${top}V${y - RADIUS}Q${x} ${y} ${x + RADIUS} ${y}H${end}`;
};

/** An SVG path of the branches beside rows `from` to `to`, each `height` px tall. */
export const branchesPath = (
	lines: readonly Line[],
	height: number,
	from = 0,
	to = lines.length
): string => {
	let path = "";
	for (let index = Math.max(0, from); index < lines.length; index += 1) {
		const line = lines[index];
		if (!line || index >= to) {
			break;
		}
		const top = index * height;
		for (const depth of line.trunks) {
			path += `M${trunkX(depth)} ${top}v${height}`;
		}
		if (line.depth === 0) {
			continue;
		}
		const start = line.first ? below(index - 1, height) : top;
		path += turn(line, index, height, start);
		if (!line.last) {
			path += `M${trunkX(line.depth)} ${top + height / 2 - RADIUS}V${top + height}`;
		}
	}
	return path;
};

/**
 * An SVG path of the way down to a page, from the top level through
 * `trail`, as far as its rows show; "" when that is the top level.
 */
export const wayPath = (
	lines: readonly Line[],
	height: number,
	trail: readonly string[]
): string => {
	let path = "";
	let above = -1;
	for (const step of trail) {
		const index = lines.findIndex(
			(each) => !each.empty && each.node.path === step
		);
		const line = lines[index];
		if (!line) {
			break;
		}
		if (line.depth > 0) {
			path += turn(line, index, height, below(above, height));
		}
		above = index;
	}
	return path;
};
