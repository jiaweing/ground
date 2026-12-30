import { describe, expect, test } from "bun:test";
import {
	datesFor,
	dayKey,
	dayOf,
	monthGrid,
	monthOf,
	onDay,
	spanAfter,
	spanOf,
	weekdayOf,
} from "../src/lib/view-dates";

const day = (text: string): number => {
	const at = dayOf(text);
	if (at === null) {
		throw new Error(`${text} is not a day`);
	}
	return at;
};
const span = (start: string, end: string) => ({
	end: day(end),
	start: day(start),
});

describe("days", () => {
	test("a day reads back, also before 1970 and on leap days", () => {
		for (const text of [
			"2026-12-30",
			"2024-02-29",
			"1969-12-31",
			"1900-03-01",
		]) {
			expect(dayKey(day(text))).toBe(text);
		}
	});

	test("what is not a date is no day", () => {
		for (const value of [null, 5, "2026-02-30", "2026-12", "soon", ["2026"]]) {
			expect(dayOf(value)).toBeNull();
		}
	});

	test("a move keeps the time of day", () => {
		const to = day("2027-01-04");
		expect(onDay("2026-12-30", to)).toBe("2027-01-04");
		expect(onDay("2026-12-30T09:30", to)).toBe("2027-01-04T09:30");
		expect(onDay(null, to)).toBe("2027-01-04");
		expect(dayOf(onDay("2026-12-30T09:30:00Z", to))).toBe(to);
	});

	test("a month shows whole weeks from the day a week starts on", () => {
		const month = monthOf(day("2026-12-30"));
		const monday = monthGrid(month, 1);
		expect(monday.length % 7).toBe(0);
		expect(monday.map(dayKey).slice(0, 2)).toEqual([
			"2026-11-30",
			"2026-12-01",
		]);
		expect(dayKey(monday.at(-1) ?? 0)).toBe("2027-01-03");
		expect(weekdayOf(monthGrid(month, 0)[0] ?? -1)).toBe(0);
	});
});

describe("spans", () => {
	test("an end before the start, or none, is one day", () => {
		expect(spanOf("2026-12-30", null)).toEqual(
			span("2026-12-30", "2026-12-30")
		);
		expect(spanOf("2026-12-30", "2026-12-01")).toEqual(
			span("2026-12-30", "2026-12-30")
		);
		expect(spanOf(null, "2026-12-30")).toEqual(
			span("2026-12-30", "2026-12-30")
		);
		expect(spanOf(null, null)).toBeNull();
	});

	test("an edge stops at the other edge", () => {
		const week = span("2026-12-21", "2026-12-27");
		expect(spanAfter(week, "move", 7)).toEqual(
			span("2026-12-28", "2027-01-03")
		);
		expect(spanAfter(week, "start", 30)).toEqual(
			span("2026-12-27", "2026-12-27")
		);
		expect(spanAfter(week, "end", -30)).toEqual(
			span("2026-12-21", "2026-12-21")
		);
	});

	test("only dates that change are written", () => {
		const now = { end: "2026-12-27", start: "2026-12-21" };
		expect(datesFor(now, span("2026-12-21", "2026-12-29"))).toEqual({
			end: "2026-12-29",
		});
		expect(datesFor(now, span("2026-12-22", "2026-12-28"))).toEqual({
			end: "2026-12-28",
			start: "2026-12-22",
		});
	});

	test("a row without an end gets one only when it is longer than a day", () => {
		const now = { end: null, start: "2026-12-21" };
		expect(datesFor(now, span("2026-12-23", "2026-12-23"))).toEqual({
			start: "2026-12-23",
		});
		expect(datesFor(now, span("2026-12-21", "2026-12-23"))).toEqual({
			end: "2026-12-23",
		});
	});
});
