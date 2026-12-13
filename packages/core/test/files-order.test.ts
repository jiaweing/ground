import { describe, expect, test } from "bun:test";
import { compareOrder, placeAt } from "../src/files/order";

/** The keys after a placement, with the moved page as "*" + its key. */
const apply = (keys: (string | null)[], index: number): (string | null)[] => {
	const placed = placeAt(keys, index);
	const next = [...keys];
	for (const { index: at, key } of placed.siblings) {
		next[at] = key;
	}
	next.splice(index, 0, placed.key);
	return next;
};

const sorted = (keys: (string | null)[]): (string | null)[] =>
	[...keys].sort(compareOrder);

describe("compareOrder", () => {
	test("keyed pages come first, by key", () => {
		expect(sorted([null, "a1", "a0", null])).toEqual(["a0", "a1", null, null]);
	});

	test("equal keys and two missing keys compare equal", () => {
		expect(compareOrder("a0", "a0")).toBe(0);
		expect(compareOrder(null, null)).toBe(0);
	});
});

describe("placeAt", () => {
	test("between keyed siblings only the moved page gets a key", () => {
		const placed = placeAt(["a0", "a1"], 1);
		expect(placed.siblings).toEqual([]);
		expect(placed.key > "a0" && placed.key < "a1").toBe(true);
	});

	test("at the top of a keyed list", () => {
		const next = apply(["a0", "a1"], 0);
		expect(sorted(next)).toEqual(next);
	});

	test("among unkeyed siblings, the ones before it get keys", () => {
		const placed = placeAt([null, null, null], 2);
		expect(placed.siblings.map((sibling) => sibling.index)).toEqual([0, 1]);
		const next = apply([null, null, null], 2);
		expect(next.slice(0, 3).every((key) => key !== null)).toBe(true);
		expect(next[3]).toBeNull();
		expect(sorted(next)).toEqual(next);
	});

	test("first among unkeyed siblings writes only the moved page", () => {
		const placed = placeAt([null, null], 0);
		expect(placed.siblings).toEqual([]);
	});

	test("after the keyed ones, before the unkeyed ones", () => {
		const placed = placeAt(["a0", null], 1);
		expect(placed.siblings).toEqual([]);
		expect(placed.key > "a0").toBe(true);
	});

	test("hand-written keys are replaced", () => {
		const next = apply(["10", "2", null], 1);
		expect(next.every((key) => key !== null)).toBe(true);
		expect(sorted(next)).toEqual(next);
	});

	test("an index past the end lands last", () => {
		const placed = placeAt(["a0"], 5);
		expect(placed.key > "a0").toBe(true);
	});
});
