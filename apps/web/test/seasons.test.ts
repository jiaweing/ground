import { describe, expect, test } from "bun:test";
import { SEASONS, seasonName, seasonOf, seasonOn } from "../src/lib/seasons";

/** A local date, as the app reads the user's own calendar day. */
const day = (month: number, date: number): Date =>
	new Date(2027, month - 1, date, 12);

const idOn = (month: number, date: number): string | null =>
	seasonOn(day(month, date))?.id ?? null;

describe("seasonOn", () => {
	test("New Year's runs from 31 December to 2 January", () => {
		expect(idOn(12, 31)).toBe("new_year");
		expect(idOn(1, 1)).toBe("new_year");
		expect(idOn(1, 2)).toBe("new_year");
		expect(idOn(1, 3)).toBeNull();
	});

	test("Christmas is the rest of December", () => {
		expect(idOn(11, 30)).toBeNull();
		expect(idOn(12, 1)).toBe("christmas");
		expect(idOn(12, 30)).toBe("christmas");
	});

	test("Chinese New Year runs from 20 January to 18 February", () => {
		expect(idOn(1, 19)).toBeNull();
		expect(idOn(1, 20)).toBe("cny");
		expect(idOn(2, 1)).toBe("cny");
		expect(idOn(2, 13)).toBe("cny");
		expect(idOn(2, 15)).toBe("cny");
		expect(idOn(2, 18)).toBe("cny");
		expect(idOn(2, 19)).toBeNull();
	});

	test("14 February is Valentine's Day alone, inside Chinese New Year", () => {
		const active = SEASONS.filter((season) => season.isActive(day(2, 14)));
		expect(active.map((season) => season.id)).toEqual(["valentine"]);
		expect(seasonOf("valentine")?.isActive(day(2, 13))).toBe(false);
		expect(seasonOf("valentine")?.isActive(day(2, 15))).toBe(false);
	});

	test("Easter runs from 15 March to 25 April, around St. Patrick's Day", () => {
		expect(idOn(3, 14)).toBeNull();
		expect(idOn(3, 15)).toBe("easter");
		expect(idOn(3, 16)).toBe("easter");
		expect(idOn(3, 17)).toBe("st_patrick");
		expect(idOn(3, 18)).toBe("easter");
		expect(idOn(4, 25)).toBe("easter");
		expect(idOn(4, 26)).toBeNull();
	});

	test("Halloween is all of October", () => {
		expect(idOn(9, 30)).toBeNull();
		expect(idOn(10, 1)).toBe("halloween");
		expect(idOn(10, 31)).toBe("halloween");
		expect(idOn(11, 1)).toBeNull();
	});

	test("a summer day has no season", () => {
		expect(idOn(7, 15)).toBeNull();
	});
});

describe("seasonName", () => {
	const name = (id: Parameters<typeof seasonOf>[0]) => {
		const season = seasonOf(id);
		return season ? seasonName(season) : null;
	};

	test("shows the display emoji, else the first particle", () => {
		expect(name("christmas")).toBe("❄️ Christmas");
		expect(name("new_year")).toBe("🥳 New Year's");
		expect(name("halloween")).toBe("🎃 Halloween");
	});

	test("every season has its own id", () => {
		const ids = SEASONS.map((season) => season.id);
		expect(new Set(ids).size).toBe(ids.length);
	});
});
