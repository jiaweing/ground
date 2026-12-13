import { PAGE_COLORS } from "../model/page";
import type { JsonValue } from "./front-matter";

/**
 * A Notion database CSV as a Ground database (docs/format.md, Databases):
 * the property types read from the values, since the export keeps none.
 */

/** Notion writes a checkbox as Yes or No. */
const CHECKBOX = /^(?:yes|no|true|false)$/i;
const CHECKED = /^(?:yes|true)$/i;
const NUMBER = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
const THOUSANDS = /,/g;
const URL_VALUE = /^https?:\/\/\S+$/i;
/** `December 10, 2026` or `December 10, 2026 3:45 PM`, as Notion exports dates. */
const NOTION_DATE =
	/^([A-Za-z]+) (\d{1,2}), (\d{4})(?: (\d{1,2}):(\d{2})(?: ?([AP]M))?)?$/i;
const ISO_DATE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/;
const LIST_SEPARATOR = /\s*,\s*/;
const SELECT_NAME =
	/status|stage|state|priority|type|category|kind|phase|level|group/i;
const TAGS_NAME = /tags?|labels?|categor|topics?/i;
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
/** Notion's status options, by group, in the order a new status shows them. */
const STATUS_GROUPS: Record<string, "done" | "in-progress" | "todo"> = {
	complete: "done",
	completed: "done",
	doing: "in-progress",
	done: "done",
	"in progress": "in-progress",
	"not started": "todo",
	"to do": "todo",
	todo: "todo",
};
const GROUP_ORDER = ["todo", "in-progress", "done"];
const STATUS_COLORS = { done: "green", "in-progress": "blue", todo: "gray" };
const DEFAULT_STATUS = ["Not started", "In progress", "Done"];
const COLORS = PAGE_COLORS.filter((color) => color !== "brand");
const MAX_OPTION = 40;
const MAX_OPTIONS = 25;

const pad = (value: number): string => String(value).padStart(2, "0");

interface ParsedDate {
	date: string;
	time: string | null;
}

const parseDate = (raw: string): ParsedDate | null => {
	const notion = NOTION_DATE.exec(raw);
	if (notion) {
		const month = MONTHS.indexOf((notion[1] ?? "").toLowerCase()) + 1;
		const day = Number(notion[2]);
		if (month === 0 || day < 1 || day > 31) {
			return null;
		}
		const date = `${notion[3]}-${pad(month)}-${pad(day)}`;
		if (notion[4] === undefined) {
			return { date, time: null };
		}
		let hour = Number(notion[4]) % (notion[6] ? 12 : 24);
		if (notion[6]?.toUpperCase() === "PM") {
			hour += 12;
		}
		return { date, time: `${pad(hour)}:${notion[5]}` };
	}
	const iso = ISO_DATE.exec(raw);
	return iso?.[1] ? { date: iso[1], time: iso[2]?.slice(0, 5) ?? null } : null;
};

const listOf = (raw: string): string[] =>
	raw
		.split(LIST_SEPARATOR)
		.map((item) => item.trim())
		.filter((item) => item !== "");

const isOption = (value: string): boolean =>
	value.length <= MAX_OPTION && !value.includes("\n");

/** Distinct values in the order they first appear. */
const distinct = (values: readonly string[]): string[] => {
	const seen = new Map<string, string>();
	for (const value of values) {
		const key = value.toLowerCase();
		if (!seen.has(key)) {
			seen.set(key, value);
		}
	}
	return [...seen.values()];
};

export type ColumnType =
	| "checkbox"
	| "date"
	| "multi-select"
	| "number"
	| "select"
	| "status"
	| "text"
	| "url";

/** The type that fits every value of a column; text when nothing narrower does. */
export const columnType = (
	name: string,
	raw: readonly string[]
): { includeTime: boolean; type: ColumnType } => {
	const values = raw.map((value) => value.trim()).filter((value) => value);
	const plain = { includeTime: false };
	if (values.length === 0) {
		return { ...plain, type: "text" };
	}
	if (values.every((value) => CHECKBOX.test(value))) {
		return { ...plain, type: "checkbox" };
	}
	if (values.every((value) => NUMBER.test(value))) {
		return { ...plain, type: "number" };
	}
	const dates = values.map(parseDate);
	if (dates.every((date) => date !== null)) {
		return {
			includeTime: dates.some((date) => date?.time),
			type: "date",
		};
	}
	if (values.every((value) => URL_VALUE.test(value))) {
		return { ...plain, type: "url" };
	}
	if (
		values.every((value) => Object.hasOwn(STATUS_GROUPS, value.toLowerCase()))
	) {
		return { ...plain, type: "status" };
	}
	const items = values.flatMap(listOf);
	const options = distinct(items);
	const repeats = values.length >= 3 && options.length * 2 <= items.length;
	if (
		values.some((value) => value.includes(",")) &&
		items.every(isOption) &&
		options.length <= MAX_OPTIONS &&
		(repeats || TAGS_NAME.test(name))
	) {
		return { ...plain, type: "multi-select" };
	}
	const choices = distinct(values);
	if (
		values.every(isOption) &&
		choices.length <= MAX_OPTIONS &&
		(SELECT_NAME.test(name) ||
			(values.length >= 3 && choices.length * 2 <= values.length))
	) {
		return { ...plain, type: "select" };
	}
	return { ...plain, type: "text" };
};

/** A property definition for the database's front matter. */
export const propertyDef = (
	id: string,
	name: string,
	raw: readonly string[],
	kind: { includeTime: boolean; type: ColumnType }
): { [key: string]: JsonValue } => {
	const values = raw.map((value) => value.trim()).filter((value) => value);
	const option = (optionName: string, index: number) => ({
		color: COLORS[index % COLORS.length] ?? "gray",
		id: `${id}o${index + 1}`,
		name: optionName,
	});
	switch (kind.type) {
		case "date":
			return { id, includeTime: kind.includeTime, name, type: "date" };
		case "number":
			return { format: "number", id, name, type: "number" };
		case "select":
			return {
				id,
				name,
				options: distinct(values).map(option),
				type: "select",
			};
		case "multi-select":
			return {
				id,
				name,
				options: distinct(values.flatMap(listOf)).map(option),
				type: "multi-select",
			};
		case "status": {
			const names = distinct([...DEFAULT_STATUS, ...values]).sort(
				(a, b) =>
					GROUP_ORDER.indexOf(STATUS_GROUPS[a.toLowerCase()] ?? "todo") -
					GROUP_ORDER.indexOf(STATUS_GROUPS[b.toLowerCase()] ?? "todo")
			);
			return {
				id,
				name,
				options: names.map((statusName, index) => {
					const group = STATUS_GROUPS[statusName.toLowerCase()] ?? "todo";
					return {
						...option(statusName, index),
						color: STATUS_COLORS[group],
						group,
					};
				}),
				type: "status",
			};
		}
		default:
			return { id, name, type: kind.type };
	}
};

/** A cell as the row's front matter value; undefined for an empty cell. */
export const cellValue = (
	raw: string,
	kind: { includeTime: boolean; type: ColumnType }
): JsonValue | undefined => {
	const value = raw.trim();
	if (value === "") {
		return;
	}
	switch (kind.type) {
		case "checkbox":
			return CHECKED.test(value);
		case "number":
			return Number(value.replace(THOUSANDS, ""));
		case "date": {
			const date = parseDate(value);
			if (!date) {
				return value;
			}
			return kind.includeTime && date.time
				? `${date.date}T${date.time}`
				: date.date;
		}
		case "multi-select":
			return listOf(value);
		default:
			return kind.type === "text" ? raw.trim() : value;
	}
};
