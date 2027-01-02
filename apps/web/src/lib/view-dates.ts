import type { PropertyDef, PropertyValue } from "@ground/core/model/database";

/**
 * Days for the calendar and the timeline, as whole numbers since 1 January
 * 1970, so moving a row by a week is `+ 7` and clocks going back never lose
 * or repeat a day.
 */

const DAY_MS = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ZONED = /(?:Z|[+-]\d{2}:?\d{2})$/i;

const numberOf = (year: number, month: number, date: number): number =>
	Math.round(Date.UTC(year, month, date) / DAY_MS);

/** The day a moment falls on, here. */
export const localDay = (at: Date): number =>
	numberOf(at.getFullYear(), at.getMonth(), at.getDate());

/** A day as its midnight here, how a calendar of `Date`s wants it. */
export const localDate = (day: number): Date => {
	const at = new Date(day * DAY_MS);
	return new Date(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
};

export const today = (): number => localDay(new Date());

/** A day as `YYYY-MM-DD`, how a note holds it. */
export const dayKey = (day: number): string =>
	new Date(day * DAY_MS).toISOString().slice(0, 10);

/** The day a date value falls on, here; null when it is not a date. */
export const dayOf = (value: PropertyValue | undefined): number | null => {
	const match = typeof value === "string" ? DATE.exec(value) : null;
	if (!match) {
		return null;
	}
	const text = value as string;
	if (ZONED.test(text) && !DATE_ONLY.test(text)) {
		const at = new Date(text);
		return Number.isNaN(at.getTime()) ? null : localDay(at);
	}
	const day = numberOf(
		Number(match[1]),
		Number(match[2]) - 1,
		Number(match[3])
	);
	return dayKey(day) === match[0] ? day : null;
};

/** The same value on another day: a time of day stays as it is. */
export const onDay = (
	value: PropertyValue | undefined,
	day: number
): string => {
	if (
		typeof value !== "string" ||
		DATE_ONLY.test(value) ||
		dayOf(value) === null
	) {
		return dayKey(day);
	}
	if (ZONED.test(value)) {
		const at = new Date(value);
		const to = new Date(day * DAY_MS);
		at.setFullYear(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
		return at.toISOString();
	}
	return value.replace(DATE, dayKey(day));
};

/** Sunday is 0. */
export const weekdayOf = (day: number): number => (((day + 4) % 7) + 7) % 7;

/** Months as whole numbers too: January of year 0 is 0. */
export const monthOf = (day: number): number => {
	const at = new Date(day * DAY_MS);
	return at.getUTCFullYear() * 12 + at.getUTCMonth();
};

export const firstOfMonth = (month: number): number =>
	numberOf(Math.floor(month / 12), ((month % 12) + 12) % 12, 1);

/** The number of a day in its month. */
export const dateOf = (day: number): number =>
	new Date(day * DAY_MS).getUTCDate();

/** The days a month's grid shows: whole weeks, from the week of the first. */
export const monthGrid = (month: number, startsOn: number): number[] => {
	const first = firstOfMonth(month);
	const last = firstOfMonth(month + 1) - 1;
	const from = first - ((weekdayOf(first) - startsOn + 7) % 7);
	const weeks = Math.ceil((last - from + 1) / 7);
	return Array.from({ length: weeks * 7 }, (_, at) => from + at);
};

const written = (day: number, options: Intl.DateTimeFormatOptions): string =>
	new Date(day * DAY_MS).toLocaleDateString("en-GB", {
		...options,
		timeZone: "UTC",
	});

/** "December 2026" */
export const monthName = (month: number): string =>
	written(firstOfMonth(month), { month: "long", year: "numeric" });

/** "Dec 2026", for a narrow header */
export const shortMonthName = (month: number): string =>
	written(firstOfMonth(month), { month: "short", year: "numeric" });

/** "Wednesday 30 December" */
export const dayName = (day: number): string =>
	written(day, { day: "numeric", month: "long", weekday: "long" });

/** "30 Dec 2026" */
export const shortDay = (day: number): string =>
	written(day, { day: "numeric", month: "short", year: "numeric" });

/** "Wed" */
export const weekdayName = (day: number): string =>
	written(day, { weekday: "short" });

/** Not every browser has either, and older ones have only the second. */
interface WeekLocale {
	getWeekInfo?: () => { firstDay: number };
	weekInfo?: { firstDay: number };
}

/** The day a week starts on where the reader is; Monday when that is unknown. */
export const weekStart = (): number => {
	try {
		const here: WeekLocale = new Intl.Locale(navigator.language);
		const info = here.getWeekInfo?.() ?? here.weekInfo;
		return (info?.firstDay ?? 1) % 7;
	} catch {
		return 1;
	}
};

/** The date a view goes by: its own, else the first date property. */
export const datePropertyOf = (
	properties: readonly PropertyDef[],
	id: string | null
): PropertyDef | null => {
	const dates = properties.filter((property) => property.type === "date");
	return dates.find((property) => property.id === id) ?? dates[0] ?? null;
};

/** The date a timeline's bars end on, when the view names one. */
export const endPropertyOf = (
	properties: readonly PropertyDef[],
	id: string | null,
	start: PropertyDef | null
): PropertyDef | null =>
	properties.find(
		(property) =>
			property.id === id && property.type === "date" && property !== start
	) ?? null;

export interface Span {
	end: number;
	start: number;
}

/** The days a bar covers. An end before the start, or none, makes it one day. */
export const spanOf = (
	start: PropertyValue | undefined,
	end: PropertyValue | undefined
): Span | null => {
	const from = dayOf(start) ?? dayOf(end);
	if (from === null) {
		return null;
	}
	return { end: Math.max(from, dayOf(end) ?? from), start: from };
};

export type SpanMove = "end" | "move" | "start";

/** A span moved by whole days, or with one of its edges moved. */
export const spanAfter = (span: Span, how: SpanMove, days: number): Span => {
	if (how === "start") {
		return { end: span.end, start: Math.min(span.start + days, span.end) };
	}
	if (how === "end") {
		return { end: Math.max(span.end + days, span.start), start: span.start };
	}
	return { end: span.end + days, start: span.start + days };
};

/**
 * The dates to write so a row covers `span`: only those that change, and an
 * end only for a row that has one or now needs one.
 */
export const datesFor = (
	now: { end: PropertyValue; start: PropertyValue },
	span: Span
): { end?: string; start?: string } => {
	const from = dayOf(now.start);
	const to = dayOf(now.end);
	const dates: { end?: string; start?: string } = {};
	if (from !== span.start && (from !== null || to !== span.end)) {
		dates.start = onDay(now.start, span.start);
	}
	if (to !== span.end && (to !== null || span.end !== span.start)) {
		dates.end = onDay(now.end, span.end);
	}
	return dates;
};
