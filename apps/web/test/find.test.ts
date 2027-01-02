import { describe, expect, test } from "bun:test";
import { find, TYPO } from "../src/lib/find";

const names = (all: string[], text: string) =>
	find(all, text, (name) => ({ name })).map(({ one }) => one);

describe("find", () => {
	test("lists the same name, then a start, then a part of it", () => {
		const all = ["Meeting plan", "Planning", "Trip", "Plan"];
		expect(names(all, "plan")).toEqual(["Plan", "Planning", "Meeting plan"]);
	});

	test("lists other words after every name", () => {
		const all = [
			{ more: ["Plan"], name: "Budget" },
			{ more: [], name: "Meeting plan" },
		];
		const found = find(all, "plan", (one) => one).map(({ one }) => one.name);
		expect(found).toEqual(["Meeting plan", "Budget"]);
	});

	test("keeps the order of equal rows, or takes that of `tie`", () => {
		const all = ["Plan long", "Plan b"];
		expect(names(all, "plan")).toEqual(all);
		const byLength = find(
			all,
			"plan",
			(name) => ({ name }),
			(a, b) => a.length - b.length
		);
		expect(byLength.map(({ one }) => one)).toEqual(["Plan b", "Plan long"]);
	});

	test("does not mind accents, capitals, signs or the order of words", () => {
		expect(names(["Café"], "CAFE")).toEqual(["Café"]);
		expect(names(["Straße"], "strasse")).toEqual(["Straße"]);
		expect(names(["2027-01 notes"], "2027 01")).toEqual(["2027-01 notes"]);
		expect(names(["Trip plan"], "plan trip")).toEqual(["Trip plan"]);
	});

	test("allows a typing mistake only when nothing else fits", () => {
		expect(find(["Meeting"], "metting", (name) => ({ name }))).toEqual([
			{ at: TYPO, one: "Meeting" },
		]);
		expect(names(["Meeting", "Metting"], "metting")).toEqual(["Metting"]);
	});

	test("allows no mistake in a short word", () => {
		expect(names(["Plan"], "pln")).toEqual([]);
	});

	test("finds nothing for no text", () => {
		expect(names(["Plan"], "  ")).toEqual([]);
	});
});
