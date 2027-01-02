import { describe, expect, test } from "bun:test";
import { changedRuns, mergeText } from "../src/text/merge";

const BASE = "# Plan\n\nBuy milk\n\nCall home\n";

describe("mergeText", () => {
	test("one side changed: that side", () => {
		const other = BASE.replace("milk", "bread");
		expect(mergeText(BASE, BASE, other)).toBe(other);
		expect(mergeText(BASE, other, BASE)).toBe(other);
		expect(mergeText(BASE, other, other)).toBe(other);
	});

	test("changes in different lines are both kept", () => {
		expect(
			mergeText(
				BASE,
				BASE.replace("Buy milk", "Buy oat milk"),
				`${BASE}\nPack bags\n`
			)
		).toBe("# Plan\n\nBuy oat milk\n\nCall home\n\nPack bags\n");
	});

	test("changes in one line are both kept", () => {
		expect(
			mergeText(
				BASE,
				BASE.replace("Buy milk", "Buy oat milk"),
				BASE.replace("Buy milk", "Buy milk today")
			)
		).toBe(BASE.replace("Buy milk", "Buy oat milk today"));
	});

	test("words added at the same place are both kept", () => {
		const merged = mergeText(
			BASE,
			BASE.replace("milk", "milk and eggs"),
			BASE.replace("milk", "milk and flour")
		);
		expect(merged).toContain("eggs");
		expect(merged).toContain("flour");
		expect(merged).toContain("Call home");
	});

	test("lines added at the same place are both kept", () => {
		const merged = mergeText(
			BASE,
			`${BASE}\nFrom here\n`,
			`${BASE}\nFrom there\n`
		);
		expect(merged).toContain("here");
		expect(merged).toContain("there");
	});

	test("merging again changes nothing", () => {
		const mine = BASE.replace("milk", "milk and eggs");
		const merged = mergeText(
			BASE,
			mine,
			BASE.replace("milk", "milk and flour")
		);
		expect(mergeText(BASE, mine, merged)).toBe(merged);
		expect(mergeText(mine, mine, merged)).toBe(merged);
	});

	test("a line deleted on one side stays deleted", () => {
		const mine = BASE.replace("Call home\n", "");
		const theirs = BASE.replace("Plan", "Plans");
		expect(mergeText(BASE, mine, theirs)).toBe("# Plans\n\nBuy milk\n\n");
	});
});

describe("changedRuns", () => {
	test("tells what was added, removed and replaced", () => {
		expect(changedRuns(["a", "b", "c", "d"], ["a", "x", "c", "d", "e"])).toEqual(
			[
				{ added: 1, from: 1, removed: 1, to: 1 },
				{ added: 1, from: 4, removed: 0, to: 4 },
			]
		);
		expect(changedRuns(["a"], ["a"])).toEqual([]);
	});
});
