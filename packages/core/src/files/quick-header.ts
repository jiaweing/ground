import { nonEmpty, readIcon, splitFrontMatter } from "./note-text";

/** What the tree shows of a note, read from its front matter. */
export interface NoteHeader {
	database: boolean;
	icon: string | null;
	order: string | null;
	title: string | null;
}

export const PLAIN_HEADER: NoteHeader = {
	database: false,
	icon: null,
	order: null,
	title: null,
};

/** `key: value`, or `key:` with a list below it. */
const ENTRY = /^([A-Za-z][\w-]*):(?: +(.*))?$/;
const LIST_ITEM = /^( *)- +(.*)$/;
/** Text that starts with none of the signs that mean something in YAML. */
const PLAIN_TEXT = /^[\p{L}\p{N}\p{Extended_Pictographic}\p{RI}][^\t]*$/u;
/** Where plain text ends, or turns into a key. */
const NOT_PLAIN = /: | #|:$/;
const QUOTED = /^(?:"([^"\\\t]*)"|'([^'\t]*)')$/;
/** A list on one line, of words and numbers only. */
const WORDS = /^\[(?:[\p{L}\p{N}_-]+(?:, *[\p{L}\p{N}_-]+)*)?\]$/u;
const EMPTY_WORD = /^null$/i;
const TRAILING = / +$/;

/** A value as written, null for an empty one; undefined when only the parser can tell. */
const plainValue = (text: string): string | null | undefined => {
	const value = text.replace(TRAILING, "");
	if (value === "" || EMPTY_WORD.test(value)) {
		return null;
	}
	const quoted = QUOTED.exec(value);
	if (quoted) {
		return quoted[1] ?? quoted[2];
	}
	return PLAIN_TEXT.test(value) && !NOT_PLAIN.test(value) ? value : undefined;
};

/** Whether every item of a list is plain and lines up with the first. */
const isPlainList = (items: readonly string[]): boolean => {
	const indent = LIST_ITEM.exec(items[0] ?? "")?.[1];
	return items.every((line) => {
		const item = LIST_ITEM.exec(line);
		return item?.[1] === indent && plainValue(item?.[2] ?? "") !== undefined;
	});
};

/** The entries of front matter in which every line is plain, or null. */
const plainEntries = (yaml: string): Map<string, string | null> | null => {
	const entries = new Map<string, string | null>();
	const lines = yaml.split("\n").filter((line) => line !== "");
	let at = 0;
	while (at < lines.length) {
		const entry = ENTRY.exec(lines[at] ?? "");
		const key = entry?.[1];
		if (!key || entries.has(key)) {
			return null;
		}
		at += 1;
		const text = (entry[2] ?? "").replace(TRAILING, "");
		if (text === "") {
			const start = at;
			while (LIST_ITEM.test(lines[at] ?? "")) {
				at += 1;
			}
			if (!isPlainList(lines.slice(start, at))) {
				return null;
			}
		}
		const value = WORDS.test(text) ? null : plainValue(text);
		if (value === undefined) {
			return null;
		}
		entries.set(key, value);
	}
	return entries;
};

/**
 * The header of front matter as nearly all notes have it, a plain value on
 * each line, without the YAML parser: a large folder opens sooner, and the
 * parser can come later. Null for anything else, which `noteHeader` reads;
 * the two never differ.
 */
export const quickHeader = (head: string): NoteHeader | null => {
	if (head === "") {
		return PLAIN_HEADER;
	}
	const { yaml } = splitFrontMatter(head.replaceAll("\r\n", "\n"));
	if (yaml === null) {
		return PLAIN_HEADER;
	}
	const entries = plainEntries(yaml);
	if (!entries || entries.has("database")) {
		return null;
	}
	return {
		database: false,
		icon: readIcon(entries.get("icon") ?? null),
		order: nonEmpty(entries.get("order") ?? null),
		title: nonEmpty(entries.get("title") ?? null),
	};
};
