import type { Doc, Array as YArray, Map as YMap } from "yjs";
import {
	type DatabaseSchema,
	type PropertyDef,
	propertyDefSchema,
} from "../model/database";
import type { Origin } from "../model/events";
import { type View, viewSchema } from "../model/view";
import {
	type JsonValue,
	PROPERTY_ORDER_KEY,
	SCHEMA_KEY,
	VIEW_ORDER_KEY,
	VIEWS_KEY,
} from "./layout";

/**
 * Database layout inside the page doc: `schema` maps property id to its
 * definition, `views` maps view id to the view; `propertyOrder` and
 * `viewOrder` hold the display order. Definitions are replaced whole, so
 * concurrent edits of one property resolve last writer wins per property.
 */
const schemaMap = (doc: Doc): YMap<JsonValue> =>
	doc.getMap<JsonValue>(SCHEMA_KEY);
const viewsMap = (doc: Doc): YMap<JsonValue> =>
	doc.getMap<JsonValue>(VIEWS_KEY);
const propertyOrder = (doc: Doc): YArray<string> =>
	doc.getArray<string>(PROPERTY_ORDER_KEY);
const viewOrder = (doc: Doc): YArray<string> =>
	doc.getArray<string>(VIEW_ORDER_KEY);

/** Ordered, valid entries of a map: listed ids first, then the rest by id. */
const ordered = <T>(
	map: YMap<JsonValue>,
	order: YArray<string>,
	parse: (value: unknown) => T | null
): T[] => {
	const seen = new Set<string>();
	const ids: string[] = [];
	for (const id of order.toArray()) {
		if (map.has(id) && !seen.has(id)) {
			seen.add(id);
			ids.push(id);
		}
	}
	for (const id of [...map.keys()].sort()) {
		if (!seen.has(id)) {
			ids.push(id);
		}
	}
	const out: T[] = [];
	for (const id of ids) {
		const parsed = parse(map.get(id));
		if (parsed) {
			out.push(parsed);
		}
	}
	return out;
};

const parseProperty = (value: unknown): PropertyDef | null => {
	const result = propertyDefSchema.safeParse(value);
	return result.success ? result.data : null;
};
const parseView = (value: unknown): View | null => {
	const result = viewSchema.safeParse(value);
	return result.success ? result.data : null;
};

export const readSchema = (doc: Doc): DatabaseSchema => ({
	properties: ordered(schemaMap(doc), propertyOrder(doc), parseProperty),
});

export const readViews = (doc: Doc): View[] =>
	ordered(viewsMap(doc), viewOrder(doc), parseView);

const sameJson = (a: unknown, b: unknown): boolean =>
	JSON.stringify(a) === JSON.stringify(b);

/** Write a list of id-keyed items and their order, touching only changes. */
const writeOrdered = (
	map: YMap<JsonValue>,
	order: YArray<string>,
	items: { id: string }[]
): void => {
	const ids = new Set(items.map((item) => item.id));
	for (const key of [...map.keys()]) {
		if (!ids.has(key)) {
			map.delete(key);
		}
	}
	for (const item of items) {
		if (!sameJson(map.get(item.id), item)) {
			map.set(item.id, item as unknown as JsonValue);
		}
	}
	const nextOrder = items.map((item) => item.id);
	if (!sameJson(order.toArray(), nextOrder)) {
		order.delete(0, order.length);
		order.insert(0, nextOrder);
	}
};

export const writeSchema = (
	doc: Doc,
	schema: DatabaseSchema,
	origin: Origin
): void => {
	doc.transact(() => {
		writeOrdered(schemaMap(doc), propertyOrder(doc), schema.properties);
	}, origin);
};

export const writeViews = (doc: Doc, views: View[], origin: Origin): void => {
	doc.transact(() => {
		writeOrdered(viewsMap(doc), viewOrder(doc), views);
	}, origin);
};
