import { dayOf } from "@/lib/view-dates";

/** Dates typed by hand, for the date picker. */

const SPACES = /\s+/g;
const YEAR_FIRST = /^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/;
const YEAR_LAST = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/;
const DAY_NAME = /^(\d{1,2})[- ]([a-z]{3,})\.?,?[- ](\d{4})$/i;
const NAME_DAY = /^([a-z]{3,})\.? (\d{1,2}),? (\d{4})$/i;

const MONTHS = [
	"january",
	"february",
	"march",
	"april",
	"may",
	"june",
	"july",
	"august",
	"september",
	"october",
	"november",
	"december",
];

/** "sep", "Sept" and "September" are 9; 0 is no month. */
const monthNumber = (name = ""): number =>
	MONTHS.findIndex((month) => month.startsWith(name.toLowerCase())) + 1;

type Part = number | string | undefined;

const two = (part: Part): string => String(part).padStart(2, "0");

const dayAt = (year: Part, month: Part, date: Part): number | null =>
	dayOf(`${year}-${two(month)}-${two(date)}`);

const HINTS: Record<string, string | undefined> = {
	day: "dd",
	month: "mm",
	year: "yyyy",
};

/** How a language writes a date in numbers: "dd/mm/yyyy" in British English. */
export const dateHint = (language?: string): string => {
	const written = new Intl.DateTimeFormat(language, {
		calendar: "gregory",
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
	});
	const parts = written.formatToParts(0);
	return parts.flatMap(({ type }) => HINTS[type] ?? []).join("/");
};

/**
 * The day a typed date means, null when it is not a whole date that exists:
 * "2026-12-20", "20 Dec 2026", "Dec 20, 2026", or "20/12/2026" with the day and
 * the month in the order of `hint`.
 */
export const typedDay = (text: string, hint: string): number | null => {
	const plain = text.trim().replace(SPACES, " ");
	const yearFirst = YEAR_FIRST.exec(plain);
	if (yearFirst) {
		return dayAt(yearFirst[1], yearFirst[2], yearFirst[3]);
	}
	const yearLast = YEAR_LAST.exec(plain);
	if (yearLast) {
		return hint.indexOf("mm") < hint.indexOf("dd")
			? dayAt(yearLast[3], yearLast[1], yearLast[2])
			: dayAt(yearLast[3], yearLast[2], yearLast[1]);
	}
	const dayName = DAY_NAME.exec(plain);
	if (dayName) {
		return dayAt(dayName[3], monthNumber(dayName[2]), dayName[1]);
	}
	const nameDay = NAME_DAY.exec(plain);
	return nameDay
		? dayAt(nameDay[3], monthNumber(nameDay[1]), nameDay[2])
		: null;
};
