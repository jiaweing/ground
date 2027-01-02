import { afterEach, describe, expect, test } from "bun:test";
import { dateHint, typedDay } from "../src/lib/typed-dates";
import { dayKey, dayOf, localDate, localDay } from "../src/lib/view-dates";

const home = process.env.TZ;
const BRITISH = "dd/mm/yyyy";
const AMERICAN = "mm/dd/yyyy";

const typed = (text: string, hint = BRITISH): string | null => {
	const day = typedDay(text, hint);
	return day === null ? null : dayKey(day);
};

afterEach(() => {
	process.env.TZ = home ?? "UTC";
});

describe("a typed date", () => {
	test("is read in the usual ways to write one", () => {
		for (const text of [
			"2026-12-20",
			"2026/12/20",
			" 20 Dec 2026 ",
			"20 december 2026",
			"Dec 20, 2026",
			"20.12.2026",
		]) {
			expect(typed(text)).toBe("2026-12-20");
		}
		expect(typed("1 Sept 2026")).toBe("2026-09-01");
	});

	test("puts day and month in the reader's order", () => {
		expect(typed("3/4/2026", BRITISH)).toBe("2026-04-03");
		expect(typed("3/4/2026", AMERICAN)).toBe("2026-03-04");
	});

	test("that is half done or does not exist is refused", () => {
		for (const text of [
			"",
			"2026",
			"2026-12",
			"20/12/26",
			"31/02/2026",
			"2026-02-30",
			"20 Foo 2026",
			"soon",
		]) {
			expect(typed(text)).toBeNull();
		}
	});

	test("has a hint in the reader's language", () => {
		expect(dateHint("en-GB")).toBe(BRITISH);
		expect(dateHint("en-US")).toBe(AMERICAN);
		expect(dateHint("ja-JP")).toBe("yyyy/mm/dd");
	});
});

describe("a day picked in the calendar", () => {
	for (const zone of ["America/Los_Angeles", "UTC", "Asia/Singapore"]) {
		test(`stays that day in ${zone}`, () => {
			process.env.TZ = zone;
			for (const text of ["2026-12-20", "2026-03-08", "1969-12-31"]) {
				const date = localDate(dayOf(text) ?? 0);
				expect(date.getDate()).toBe(Number(text.slice(-2)));
				expect(dayKey(localDay(date))).toBe(text);
			}
		});
	}
});
