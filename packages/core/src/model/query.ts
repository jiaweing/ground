import {
	type DatabaseSchema,
	type PropertyDef,
	type PropertyValue,
	type RowValues,
	TITLE_PROPERTY_ID,
} from "./database";
import type { PageEntry } from "./page";
import { compareSiblings } from "./tree";
import {
	type FilterCondition,
	type FilterGroup,
	isFilterGroup,
	type Sort,
	type View,
} from "./view";

export interface DatabaseRow {
	page: PageEntry;
	values: RowValues;
}

/** The value of a property for a row; the title comes from the page. */
export const rowValue = (
	row: DatabaseRow,
	property: PropertyDef
): PropertyValue => {
	if (property.type === "title" || property.id === TITLE_PROPERTY_ID) {
		return row.page.title;
	}
	return row.values[property.name] ?? null;
};

const isEmpty = (value: PropertyValue): boolean =>
	value === null ||
	value === "" ||
	value === false ||
	(Array.isArray(value) && value.length === 0);

const asText = (value: PropertyValue): string => {
	if (value === null) {
		return "";
	}
	return Array.isArray(value) ? value.join(", ") : String(value);
};

const compareValues = (a: PropertyValue, b: PropertyValue): number => {
	if (typeof a === "number" && typeof b === "number") {
		return a - b;
	}
	if (typeof a === "boolean" && typeof b === "boolean") {
		return Number(a) - Number(b);
	}
	return asText(a).localeCompare(asText(b), undefined, {
		numeric: true,
		sensitivity: "base",
	});
};

const textMatch = (
	operator: FilterCondition["operator"],
	actual: PropertyValue,
	expected: PropertyValue
): boolean => {
	const needle = asText(expected).toLowerCase();
	if (Array.isArray(actual)) {
		const items = actual.map((item) => item.toLowerCase());
		if (operator === "contains") {
			return items.includes(needle);
		}
		if (operator === "not-contains") {
			return !items.includes(needle);
		}
	}
	const hay = asText(actual).toLowerCase();
	switch (operator) {
		case "contains":
			return hay.includes(needle);
		case "not-contains":
			return !hay.includes(needle);
		case "starts-with":
			return hay.startsWith(needle);
		case "ends-with":
			return hay.endsWith(needle);
		default:
			return false;
	}
};

/** Reads a property's value from a row of any shape. */
export type ValueOf<T> = (row: T, property: PropertyDef) => PropertyValue;

const evaluateCondition = <T>(
	condition: FilterCondition,
	row: T,
	properties: Map<string, PropertyDef>,
	readValue: ValueOf<T>
): boolean => {
	const property = properties.get(condition.property);
	if (!property) {
		return true;
	}
	const actual = readValue(row, property);
	const expected = condition.value ?? null;
	switch (condition.operator) {
		case "is-empty":
			return isEmpty(actual);
		case "is-not-empty":
			return !isEmpty(actual);
		case "equals":
			return compareValues(actual ?? false, expected ?? false) === 0;
		case "not-equals":
			return compareValues(actual ?? false, expected ?? false) !== 0;
		case "greater-than":
		case "after":
			return !isEmpty(actual) && compareValues(actual, expected) > 0;
		case "greater-or-equal":
		case "on-or-after":
			return !isEmpty(actual) && compareValues(actual, expected) >= 0;
		case "less-than":
		case "before":
			return !isEmpty(actual) && compareValues(actual, expected) < 0;
		case "less-or-equal":
		case "on-or-before":
			return !isEmpty(actual) && compareValues(actual, expected) <= 0;
		default:
			return textMatch(condition.operator, actual, expected);
	}
};

const evaluateGroup = <T>(
	group: FilterGroup,
	row: T,
	properties: Map<string, PropertyDef>,
	readValue: ValueOf<T>
): boolean => {
	const results = group.conditions.map((node) =>
		isFilterGroup(node)
			? evaluateGroup(node, row, properties, readValue)
			: evaluateCondition(node, row, properties, readValue)
	);
	return group.op === "and" ? results.every(Boolean) : results.some(Boolean);
};

const compareBySorts = <T>(
	a: T,
	b: T,
	sorts: Sort[],
	properties: Map<string, PropertyDef>,
	readValue: ValueOf<T>
): number => {
	for (const sort of sorts) {
		const property = properties.get(sort.property);
		if (!property) {
			continue;
		}
		const result = compareValues(
			readValue(a, property),
			readValue(b, property)
		);
		if (result !== 0) {
			return sort.direction === "asc" ? result : -result;
		}
	}
	return 0;
};

/**
 * Rows of any shape through a view: those that pass its filter, sorted by its
 * sorts. Rows that tie keep the order they came in.
 */
export const applyView = <T>(
	rows: T[],
	schema: DatabaseSchema,
	view: Pick<View, "filter" | "sorts"> | null,
	readValue: ValueOf<T>
): T[] => {
	const properties = new Map(schema.properties.map((p) => [p.id, p]));
	const filter = view?.filter ?? null;
	const kept = filter
		? rows.filter((row) => evaluateGroup(filter, row, properties, readValue))
		: [...rows];
	const sorts = view?.sorts ?? [];
	return sorts.length > 0
		? kept.sort((a, b) => compareBySorts(a, b, sorts, properties, readValue))
		: kept;
};

/** Rows of a view: filtered, then sorted by the view's sorts, then manual order. */
export const queryRows = (
	rows: DatabaseRow[],
	schema: DatabaseSchema,
	view: Pick<View, "filter" | "sorts"> | null
): DatabaseRow[] => {
	const live = rows
		.filter((row) => row.page.trashedAt === null)
		.sort((a, b) => compareSiblings(a.page, b.page));
	return applyView(live, schema, view, rowValue);
};
