import type { JsonValue } from "@ground/core/files/front-matter";
import type {
	PropertyDef,
	PropertyValue,
	SelectOption,
} from "@ground/core/model/database";
import type { PageColor } from "@ground/core/model/page";
import type { DatabaseRow } from "@/lib/pages";
import { placeName } from "@/lib/places";

/**
 * Database values as views read and show them: a row's value for a property,
 * its text, and the colour of a select or status option (docs/format.md,
 * Databases; docs/design/app-ui.md, Property values).
 */

/** A front matter value as a property value; objects and nested lists read as empty. */
export const propertyValue = (value: JsonValue | undefined): PropertyValue => {
	if (value === undefined || value === null || typeof value === "object") {
		if (Array.isArray(value)) {
			return value.filter((item) => item !== null).map(String);
		}
		return null;
	}
	return value;
};

/** A row's value for a property; the title is the note's title. */
export const rowValue = (
	row: DatabaseRow,
	property: PropertyDef
): PropertyValue =>
	property.type === "title"
		? row.title
		: propertyValue(row.values[property.name]);

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A date as "12 Dec 2026", with the time when it has one. */
export const formatDate = (value: string): string => {
	const date = new Date(DATE_ONLY.test(value) ? `${value}T00:00:00` : value);
	if (Number.isNaN(date.getTime())) {
		return value;
	}
	const day = date.toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
	return DATE_ONLY.test(value)
		? day
		: `${day} ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

/** A value as one line of text, as a list or card shows it. */
export const valueText = (
	property: PropertyDef,
	value: PropertyValue
): string => {
	if (value === null || value === "") {
		return "";
	}
	if (property.type === "place") {
		return placeName(value);
	}
	if (Array.isArray(value)) {
		return value.join(", ");
	}
	if (property.type === "date" && typeof value === "string") {
		return formatDate(value);
	}
	if (property.type === "checkbox") {
		return value === true ? property.name : "";
	}
	return String(value);
};

/** Whether a value counts as empty: no chip, no text. */
export const isEmptyValue = (value: PropertyValue): boolean =>
	value === null ||
	value === "" ||
	value === false ||
	(Array.isArray(value) && value.length === 0);

/** The options of a select, multi-select or status property; none for other types. */
export const optionsOf = (property: PropertyDef): SelectOption[] =>
	"options" in property ? property.options : [];

/** The colour of an option by name, gray when the value is not one of the options. */
export const optionColor = (property: PropertyDef, name: string): PageColor =>
	optionsOf(property).find((option) => option.name === name)?.color ?? "gray";

/** Chip fill and text for each option colour. */
export const CHIP_COLOR: Record<PageColor, string> = {
	blue: "bg-page-blue-bg text-page-blue",
	brand: "bg-brand/15 text-brand",
	gray: "bg-page-gray-bg text-page-gray",
	green: "bg-page-green-bg text-page-green",
	orange: "bg-page-orange-bg text-page-orange",
	pink: "bg-page-pink-bg text-page-pink",
	purple: "bg-page-purple-bg text-page-purple",
	red: "bg-page-red-bg text-page-red",
	yellow: "bg-page-yellow-bg text-page-yellow",
};

/** The dot before a status chip. */
export const DOT_COLOR: Record<PageColor, string> = {
	blue: "bg-page-blue",
	brand: "bg-brand",
	gray: "bg-page-gray",
	green: "bg-page-green",
	orange: "bg-page-orange",
	pink: "bg-page-pink",
	purple: "bg-page-purple",
	red: "bg-page-red",
	yellow: "bg-page-yellow",
};

/** Property types a board can group by: one value per row, from a fixed list. */
export const canGroupBy = (property: PropertyDef): boolean =>
	property.type === "select" || property.type === "status";
