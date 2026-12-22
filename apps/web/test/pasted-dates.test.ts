import { afterEach, describe, expect, test } from "bun:test";
import {
	formatDateToString,
	parsePastedCellValue,
} from "../src/lib/data-grid-utils";

const home = process.env.TZ;

/** The day a date cell keeps after `text` is pasted into it. */
const pastedDay = (text: string): string | null => {
	const pasted = parsePastedCellValue(text, { variant: "date" });
	return pasted?.value instanceof Date
		? formatDateToString(pasted.value)
		: null;
};

afterEach(() => {
	process.env.TZ = home ?? "UTC";
});

describe("a date pasted into a table", () => {
	for (const zone of ["America/Los_Angeles", "UTC", "Asia/Singapore"]) {
		test(`keeps its day in ${zone}`, () => {
			process.env.TZ = zone;
			expect(pastedDay("2026-12-20")).toBe("2026-12-20");
			expect(parsePastedCellValue("2026-12-20", undefined)?.value).toBe(
				new Date(2026, 11, 20).toLocaleDateString()
			);
		});
	}

	test("with a time is the day it falls on for the reader", () => {
		process.env.TZ = "America/Los_Angeles";
		expect(pastedDay("2026-12-20T02:00:00Z")).toBe("2026-12-19");
		process.env.TZ = "Asia/Singapore";
		expect(pastedDay("2026-12-19T20:00:00Z")).toBe("2026-12-20");
	});

	test("that does not exist is refused", () => {
		expect(pastedDay("2026-02-31")).toBeNull();
	});
});
