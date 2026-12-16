import { Doc, XmlText, type Map as YMap } from "yjs";
import type { RowValues } from "../model/database";
import type { Origin } from "../model/events";
import type { PageMeta } from "../model/page";
import { pageMetaSchema } from "../model/page-schema";

/**
 * Yjs layout of one page (see docs/format.md). Every page, database and
 * folder is one Doc whose guid is the page id:
 * - `content` XmlText: the Plate value, the shared type `@platejs/yjs` binds.
 * - `meta` Y.Map: the PageMeta fields, plain JSON values.
 * - `props` Y.Map: other front matter keys (row values, tags, aliases), by key.
 * - databases add `schema`, `propertyOrder`, `views` and `viewOrder`.
 */
export const CONTENT_KEY = "content";
export const META_KEY = "meta";
export const PROPS_KEY = "props";
export const SCHEMA_KEY = "schema";
export const PROPERTY_ORDER_KEY = "propertyOrder";
export const VIEWS_KEY = "views";
export const VIEW_ORDER_KEY = "viewOrder";

export type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| { [key: string]: JsonValue };

export const getContent = (doc: Doc): XmlText => doc.get(CONTENT_KEY, XmlText);
export const getMetaMap = (doc: Doc): YMap<JsonValue> =>
	doc.getMap<JsonValue>(META_KEY);
export const getPropsMap = (doc: Doc): YMap<JsonValue> =>
	doc.getMap<JsonValue>(PROPS_KEY);

/** A new page doc. The guid is the page id so sync and providers agree on it. */
export const createPageDoc = (id: string): Doc => new Doc({ guid: id });

/** Meta of a doc, or null when the doc has no valid meta yet. */
export const readMeta = (doc: Doc): PageMeta | null => {
	const parsed = pageMetaSchema.safeParse(getMetaMap(doc).toJSON());
	return parsed.success ? parsed.data : null;
};

const sameJson = (a: unknown, b: unknown): boolean =>
	JSON.stringify(a) === JSON.stringify(b);

/** Set only the meta keys that change, in one transaction. */
export const writeMeta = (
	doc: Doc,
	patch: Partial<PageMeta>,
	origin: Origin
): void => {
	const map = getMetaMap(doc);
	doc.transact(() => {
		for (const [key, value] of Object.entries(patch)) {
			if (value === undefined || sameJson(map.get(key), value)) {
				continue;
			}
			map.set(key, value as JsonValue);
		}
	}, origin);
};

export const readProps = (doc: Doc): RowValues => {
	const out: RowValues = {};
	for (const [key, value] of getPropsMap(doc).entries()) {
		out[key] = value as RowValues[string];
	}
	return out;
};

/**
 * Set props; keys in `unset` are removed. A key set to `null` stays as an
 * empty property, the way Obsidian shows `key:` with no value.
 */
export const writeProps = (
	doc: Doc,
	patch: Record<string, JsonValue>,
	origin: Origin,
	unset: readonly string[] = []
): void => {
	const map = getPropsMap(doc);
	doc.transact(() => {
		for (const key of unset) {
			if (map.has(key)) {
				map.delete(key);
			}
		}
		for (const [key, value] of Object.entries(patch)) {
			if (!(map.has(key) && sameJson(map.get(key), value))) {
				map.set(key, value);
			}
		}
	}, origin);
};

/** Replace all props with `next`, touching only keys that differ. */
export const replaceProps = (
	doc: Doc,
	next: Record<string, JsonValue>,
	origin: Origin
): void => {
	const current = getPropsMap(doc);
	const unset = [...current.keys()].filter((key) => !(key in next));
	writeProps(doc, next, origin, unset);
};
