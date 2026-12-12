import { describe, expect, test } from "bun:test";
import { hasHiddenChars, stripHiddenChars } from "../src/text/hidden";

const HIDDEN = [
	"\u0000",
	"\u0009",
	"\u000a",
	"\u001f",
	"\u007f",
	"\u0085",
	"\u009f",
	"\u061c",
	"\u200b",
	"\u200c",
	"\u200d",
	"\u200e",
	"\u200f",
	"\u2028",
	"\u2029",
	"\u202a",
	"\u202b",
	"\u202c",
	"\u202d",
	"\u202e",
	"\u2060",
	"\u2066",
	"\u2067",
	"\u2068",
	"\u2069",
	"\ufeff",
];

describe("hidden characters", () => {
	test("finds and strips each one", () => {
		for (const char of HIDDEN) {
			expect(hasHiddenChars(`a${char}b`)).toBe(true);
			expect(stripHiddenChars(`a${char}b${char}`)).toBe("ab");
		}
	});

	test("strips every one, not just the first", () => {
		expect(stripHiddenChars(HIDDEN.join(""))).toBe("");
		expect(stripHiddenChars("photo\u202egnp.exe")).toBe("photognp.exe");
	});

	test("leaves visible text alone", () => {
		for (const text of [
			"Launch plan",
			"caf\u00e9 \u4e2d\u6587",
			"\u{1f600} smile",
			"a\u00a0b",
			"\u2027\u202f\u2070",
		]) {
			expect(hasHiddenChars(text)).toBe(false);
			expect(stripHiddenChars(text)).toBe(text);
		}
	});

	test("gives the same answer on repeated calls", () => {
		expect(hasHiddenChars("a\u200bb")).toBe(true);
		expect(hasHiddenChars("a\u200bb")).toBe(true);
		expect(hasHiddenChars("ab")).toBe(false);
	});
});
