import { describe, expect, test } from "bun:test";
import { type Spot, stepFrom } from "../src/lib/emoji-grid";

/** Two grids, four wide: one of five emoji, one of ten. */
const step = (grid: number, at: number, key: string): Spot | null =>
	stepFrom([5, 10], 4, { at, grid }, key);

describe("an arrow key in the emoji grids", () => {
	test("goes one to the side, and on into the next grid", () => {
		expect(step(0, 1, "ArrowRight")).toEqual({ at: 2, grid: 0 });
		expect(step(0, 1, "ArrowLeft")).toEqual({ at: 0, grid: 0 });
		expect(step(0, 4, "ArrowRight")).toEqual({ at: 0, grid: 1 });
		expect(step(1, 0, "ArrowLeft")).toEqual({ at: 4, grid: 0 });
	});

	test("goes one row up or down", () => {
		expect(step(1, 1, "ArrowDown")).toEqual({ at: 5, grid: 1 });
		expect(step(1, 5, "ArrowUp")).toEqual({ at: 1, grid: 1 });
	});

	test("takes the last emoji where the row below is shorter", () => {
		expect(step(0, 2, "ArrowDown")).toEqual({ at: 4, grid: 0 });
		expect(step(1, 7, "ArrowDown")).toEqual({ at: 9, grid: 1 });
	});

	test("stays in its column from grid to grid", () => {
		expect(step(0, 4, "ArrowDown")).toEqual({ at: 0, grid: 1 });
		expect(step(1, 0, "ArrowUp")).toEqual({ at: 4, grid: 0 });
		expect(step(1, 2, "ArrowUp")).toEqual({ at: 4, grid: 0 });
	});

	test("goes back to the search from the top", () => {
		expect(step(0, 3, "ArrowUp")).toBeNull();
		expect(step(0, 0, "ArrowLeft")).toBeNull();
	});

	test("stays on the last emoji at the end", () => {
		expect(step(1, 9, "ArrowRight")).toEqual({ at: 9, grid: 1 });
		expect(step(1, 9, "ArrowDown")).toEqual({ at: 9, grid: 1 });
	});
});
