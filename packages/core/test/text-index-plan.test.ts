import { describe, expect, test } from "bun:test";
import {
	knownVectors,
	lengthBatches,
	pauseLeft,
	usedFirst,
} from "../src/text/index-plan";

const textOf = (length: number) => "a".repeat(length);

describe("lengthBatches", () => {
	test("puts texts of about one length together", () => {
		const texts = [1000, 300, 950, 320].map(textOf);
		expect(lengthBatches(texts, 4)).toEqual([
			[1, 3],
			[2, 0],
		]);
	});

	test("keeps to the largest group", () => {
		const texts = [500, 500, 500, 500, 500].map(textOf);
		expect(lengthBatches(texts, 2).map((batch) => batch.length)).toEqual([
			2, 2, 1,
		]);
		expect(lengthBatches(texts, 1)).toHaveLength(5);
	});

	test("short texts go together whatever their lengths", () => {
		expect(lengthBatches([5, 190, 60].map(textOf), 4)).toEqual([[0, 2, 1]]);
	});

	test("has every text once", () => {
		const texts = Array.from({ length: 50 }, (_text, index) =>
			textOf((index * 137) % 1000)
		);
		const places = lengthBatches(texts, 4).flat();
		expect(places.sort((left, right) => left - right)).toEqual(
			texts.map((_text, index) => index)
		);
		expect(lengthBatches([], 4)).toEqual([]);
	});
});

test("usedFirst puts the pages opened last first and keeps the other order", () => {
	const notes = ["A.md", "B.md", "C.md", "D.md"].map((path) => ({ path }));
	expect(
		usedFirst(notes, ["C.md", "Gone.md", "B.md"]).map(({ path }) => path)
	).toEqual(["C.md", "B.md", "A.md", "D.md"]);
});

test("knownVectors finds the passages that did not change", () => {
	const chunks = [
		{ text: "one", vector: [1] },
		{ text: "two", vector: [2] },
	];
	expect(knownVectors(["new", "two"], chunks)).toEqual([undefined, [2]]);
	expect(knownVectors(["one"])).toEqual([undefined]);
});

test("pauseLeft waits for a pause, but not for ever", () => {
	const limits = { longest: 300, quiet: 60 };
	expect(pauseLeft(0, 0, limits)).toBe(60);
	expect(pauseLeft(0, 200, limits)).toBe(60);
	expect(pauseLeft(0, 270, limits)).toBe(30);
	expect(pauseLeft(0, 400, limits)).toBe(0);
});
