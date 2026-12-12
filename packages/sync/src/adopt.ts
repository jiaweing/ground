import type { Block } from "@ground/core/model/content";
import type { Origin } from "@ground/core/model/events";
import { readValue, replaceValue } from "@ground/core/yjs/content";
import {
	readSchema,
	readViews,
	writeSchema,
	writeViews,
} from "@ground/core/yjs/database";
import {
	createPageDoc,
	type JsonValue,
	readMeta,
	readProps,
	replaceProps,
	writeMeta,
} from "@ground/core/yjs/layout";
import { applyUpdate, type Doc } from "yjs";

/** What this device had in a doc before the host's copy was merged into it. */
export interface OwnCopy {
	props: Record<string, JsonValue>;
	value: Block[];
}

export const ownCopyOf = (doc: Doc): OwnCopy => ({
	props: readProps(doc) as Record<string, JsonValue>,
	value: readValue(doc),
});

/** The same value with object keys in sorted order, at every depth. */
const sortKeys = (value: unknown): unknown => {
	if (Array.isArray(value)) {
		return value.map(sortKeys);
	}
	if (value === null || typeof value !== "object") {
		return value;
	}
	const record = value as Record<string, unknown>;
	return Object.fromEntries(
		Object.keys(record)
			.sort()
			.map((key) => [key, sortKeys(record[key])])
	);
};

/**
 * A block's identity, ignoring key order: two docs list a block's keys in the order their own
 * updates set them, so the same block can read back with its keys in a different order.
 */
const blockText = (block: Block): string => JSON.stringify(sortKeys(block));

/**
 * Settles a doc whose Yjs history is unrelated to the host's: both devices imported the same file
 * before they were paired. Merging two unrelated histories puts both copies of the body side by
 * side, so once the host's state is in `doc` this rewrites it, in one transaction, to the host's
 * page. Blocks and properties only this device had are kept after the host's, so nothing typed
 * here is lost; title, icon, database schema and views are the host's.
 */
export const settleOnHost = (
	doc: Doc,
	hostState: Uint8Array,
	own: OwnCopy,
	origin: Origin
): void => {
	const host = createPageDoc(doc.guid);
	applyUpdate(host, hostState);
	const hostValue = readValue(host);
	const hostBlocks = new Set(hostValue.map(blockText));
	const value = [
		...hostValue,
		...own.value.filter((block) => !hostBlocks.has(blockText(block))),
	];
	const meta = readMeta(host);
	doc.transact(() => {
		replaceValue(doc, value, origin);
		if (meta) {
			writeMeta(doc, meta, origin);
		}
		replaceProps(
			doc,
			{ ...own.props, ...(readProps(host) as Record<string, JsonValue>) },
			origin
		);
		writeSchema(doc, readSchema(host), origin);
		writeViews(doc, readViews(host), origin);
	}, origin);
	host.destroy();
};
