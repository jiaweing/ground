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

const evaluateCondition = (
	condition: FilterCondition,
	row: DatabaseRow,
	properties: Map<string, PropertyDef>
): boolean => {
	const property = properties.get(condition.property);
	if (!property) {
		return true;
	}
	const actual = rowValue(row, property);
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

const evaluateGroup = (
	group: FilterGroup,
	row: DatabaseRow,
	properties: Map<string, PropertyDef>
): boolean => {
	const results = group.conditions.map((node) =>
		isFilterGroup(node)
			? evaluateGroup(node, row, properties)
			: evaluateCondition(node, row, properties)
	);
	return group.op === "and" ? results.every(Boolean) : results.some(Boolean);
};

const sortRows = (
	rows: DatabaseRow[],
	sorts: Sort[],
	properties: Map<string, PropertyDef>
): DatabaseRow[] =>
	rows.sort((a, b) => {
		for (const sort of sorts) {
			const property = properties.get(sort.property);
			if (!property) {
				continue;
			}
			const result = compareValues(
				rowValue(a, property),
				rowValue(b, property)
			);
			if (result !== 0) {
				return sort.direction === "asc" ? result : -result;
			}
		}
		return compareSiblings(a.page, b.page);
	});

/** Rows of a view: filtered, then sorted by the view's sorts, then manual order. */
export const queryRows = (
	rows: DatabaseRow[],
	schema: DatabaseSchema,
	view: Pick<View, "filter" | "sorts"> | null
): DatabaseRow[] => {
	const properties = new Map(schema.properties.map((p) => [p.id, p]));
	const live = rows.filter((row) => row.page.trashedAt === null);
	const filter = view?.filter ?? null;
	const filtered = filter
		? live.filter((row) => evaluateGroup(filter, row, properties))
		: live;
	return sortRows(filtered, view?.sorts ?? [], properties);
};
