import { describe, expect, test } from "bun:test";
import { dot, pageChunks, rankPages, textHash, unit } from "../src/text/chunks";

describe("pageChunks", () => {
	test("joins whole lines into passages under the limit", () => {
		const file =
			"---\ntitle: Plan\n---\n# Plan\n\nFirst line\n\n- second\n- third\n";
		expect(pageChunks(file, 1000)).toEqual(["Plan\nFirst line\nsecond\nthird"]);
	});

	test("starts a new passage when the next line does not fit", () => {
		const file = "aaaa aaaa\n\nbbbb bbbb\n\ncccc\n";
		expect(pageChunks(file, 12)).toEqual(["aaaa aaaa", "bbbb bbbb", "cccc"]);
	});

	test("cuts one long line between words", () => {
		const line = "word ".repeat(30).trim();
		const chunks = pageChunks(line, 40);
		expect(chunks.length).toBeGreaterThan(3);
		for (const chunk of chunks) {
			expect(chunk.length).toBeLessThanOrEqual(40);
		}
		expect(chunks.join(" ")).toBe(line);
	});

	test("a page with no text has no passages", () => {
		expect(pageChunks("---\nid: x\n---\n\n")).toEqual([]);
	});
});

describe("vectors", () => {
	test("unit scales to length 1 and can cut dimensions", () => {
		const vector = unit([3, 4]);
		expect(vector[0]).toBeCloseTo(0.6);
		expect(vector[1]).toBeCloseTo(0.8);
		expect(unit([1, 2, 3, 4], 2).length).toBe(2);
		expect(dot(unit([1, 2, 3, 4], 2), unit([1, 2, 3, 4], 2))).toBeCloseTo(1);
	});

	test("rankPages takes each page's best passage, best page first", () => {
		const hits = rankPages(
			[1, 0],
			[
				{
					chunks: [
						{ text: "far", vector: [0, 1] },
						{ text: "near", vector: [0.9, 0.1] },
					],
					path: "A.md",
				},
				{ chunks: [{ text: "exact", vector: [1, 0] }], path: "B.md" },
				{ chunks: [], path: "C.md" },
			],
			5
		);
		expect(hits.map((hit) => [hit.path, hit.text])).toEqual([
			["B.md", "exact"],
			["A.md", "near"],
		]);
	});

	test("rankPages keeps the limit and the floor", () => {
		const pages = [0.1, 0.5, 0.9].map((value, index) => ({
			chunks: [{ text: `${index}`, vector: [value] }],
			path: `${index}.md`,
		}));
		expect(rankPages([1], pages, 1).map((hit) => hit.path)).toEqual(["2.md"]);
		expect(rankPages([1], pages, 5, 0.4).map((hit) => hit.path)).toEqual([
			"2.md",
			"1.md",
		]);
	});
});

test("textHash changes with the text and stays the same for the same text", () => {
	expect(textHash("one")).toBe(textHash("one"));
	expect(textHash("one")).not.toBe(textHash("onf"));
	expect(textHash("")).not.toBe(textHash(" "));
});
