import { Document, isMap, isScalar, parseDocument } from "yaml";
import { isGroundKey } from "../model/page";
import {
	type FrontMatter,
	type JsonValue,
	metaEntries,
	type NoteMeta,
	type Props,
} from "./front-matter";

/**
 * Writes front matter by editing only the keys whose values changed: every
 * other line, comment and quote style of the YAML stays byte-identical.
 */

interface Edit {
	end: number;
	start: number;
	text: string;
}

const WHITESPACE_ONLY = /^\s*$/;

/** One `key: value` entry as YAML, block style, never folded. */
const pairYaml = (key: string, value: JsonValue): string =>
	new Document({ [key]: value }).toString({ lineWidth: 0 });

export const jsonEqual = (left: unknown, right: unknown): boolean => {
	if (left === right) {
		return true;
	}
	if (Array.isArray(left) || Array.isArray(right)) {
		return (
			Array.isArray(left) &&
			Array.isArray(right) &&
			left.length === right.length &&
			left.every((item, index) => jsonEqual(item, right[index]))
		);
	}
	if (
		typeof left !== "object" ||
		typeof right !== "object" ||
		left === null ||
		right === null
	) {
		return false;
	}
	const leftKeys = Object.keys(left);
	const rightRecord = right as Record<string, unknown>;
	return (
		leftKeys.length === Object.keys(right).length &&
		leftKeys.every(
			(key) =>
				key in rightRecord &&
				jsonEqual((left as Record<string, unknown>)[key], rightRecord[key])
		)
	);
};

/** Every entry Ground writes: its keys in format order, then the properties. */
const entriesOf = (
	meta: NoteMeta,
	props: Props
): Map<string, JsonValue | undefined> => {
	const entries = new Map(metaEntries(meta));
	for (const [key, value] of Object.entries(props)) {
		if (!isGroundKey(key)) {
			entries.set(key, value);
		}
	}
	return entries;
};

const lineStart = (source: string, at: number): number =>
	source.lastIndexOf("\n", at - 1) + 1;

const lineEnd = (source: string, at: number): number => {
	if (at > 0 && source[at - 1] === "\n") {
		return at;
	}
	const newline = source.indexOf("\n", at);
	return newline === -1 ? source.length : newline + 1;
};

/**
 * Where each top-level key's lines are in the YAML source, by key. Null for
 * a flow map (`{ a: 1, b: 2 }`), whose keys share lines.
 */
const keySpans = (
	source: string
): Map<string, { end: number; start: number }> | null => {
	const spans = new Map<string, { end: number; start: number }>();
	const doc = parseDocument(source);
	if (!isMap(doc.contents)) {
		return spans;
	}
	if (doc.contents.flow) {
		return null;
	}
	for (const pair of doc.contents.items) {
		if (!(isScalar(pair.key) && pair.key.range)) {
			continue;
		}
		const valueRange = (pair.value as { range?: number[] } | null)?.range;
		const valueEnd = Math.max(pair.key.range[1], valueRange?.[1] ?? 0);
		spans.set(String(pair.key.value), {
			end: lineEnd(source, valueEnd),
			start: lineStart(source, pair.key.range[0]),
		});
	}
	return spans;
};

const applyEdits = (source: string, edits: Edit[]): string => {
	let out = source;
	for (const edit of [...edits].sort(
		(left, right) => right.start - left.start
	)) {
		out = `${out.slice(0, edit.start)}${edit.text}${out.slice(edit.end)}`;
	}
	return out;
};

const freshYaml = (entries: Map<string, JsonValue | undefined>): string => {
	let out = "";
	for (const [key, value] of entries) {
		if (value !== undefined) {
			out += pairYaml(key, value);
		}
	}
	return out;
};

interface Changes {
	appended: string;
	edits: Edit[];
	prepended: string;
}

type Entries = Map<string, JsonValue | undefined>;

/**
 * The edits that turn the previous entries into the wanted ones: a key that
 * has a span in the source is rewritten in place, a new Ground key goes
 * first and any other new key goes last.
 */
const changesBetween = (
	had: Entries,
	wanted: Entries,
	spans: Map<string, { end: number; start: number }>
): Changes => {
	const changes: Changes = { appended: "", edits: [], prepended: "" };
	for (const key of new Set([...had.keys(), ...wanted.keys()])) {
		const value = wanted.get(key);
		if (jsonEqual(had.get(key), value)) {
			continue;
		}
		const span = spans.get(key);
		const text = value === undefined ? "" : pairYaml(key, value);
		if (span) {
			changes.edits.push({ ...span, text });
		} else if (isGroundKey(key)) {
			changes.prepended += text;
		} else {
			changes.appended += text;
		}
	}
	return changes;
};

/** Front matter whose keys cannot be located: kept unless a value changed. */
const rewriteWhole = (
	source: string,
	had: Entries,
	wanted: Entries
): string | null => {
	const same = [...new Set([...had.keys(), ...wanted.keys()])].every((key) =>
		jsonEqual(had.get(key), wanted.get(key))
	);
	return same ? source : freshYaml(wanted) || null;
};

/**
 * The front matter YAML for a note, or null when it needs none. With the
 * note's previous front matter, only keys whose value changed are touched;
 * keys that are neither Ground keys nor in `props` are removed, new keys are
 * appended. Front matter that did not parse is returned as it was.
 */
export const writeFrontMatter = (
	previous: FrontMatter | null,
	meta: NoteMeta,
	props: Props
): string | null => {
	const wanted = entriesOf(meta, props);
	if (previous === null || previous.source === null) {
		const yaml = freshYaml(wanted);
		return yaml === "" ? null : yaml;
	}
	const { source, valid } = previous;
	if (!valid) {
		return source;
	}
	const had = entriesOf(previous.meta, previous.props);
	const spans = keySpans(source);
	if (spans === null) {
		return rewriteWhole(source, had, wanted);
	}
	const { appended, edits, prepended } = changesBetween(had, wanted, spans);
	const edited = applyEdits(source, edits);
	const base = edited === "" || edited.endsWith("\n") ? edited : `${edited}\n`;
	const yaml =
		prepended === "" && appended === ""
			? edited
			: `${prepended}${base}${appended}`;
	if (WHITESPACE_ONLY.test(yaml) && !WHITESPACE_ONLY.test(source)) {
		return null;
	}
	return yaml;
};
