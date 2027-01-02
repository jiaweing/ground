import {
	joinFrontMatter,
	type JsonValue,
	type NoteMeta,
	parseFrontMatter,
} from "@ground/core/files/front-matter";
import {
	jsonEqual,
	writeFrontMatter,
} from "@ground/core/files/front-matter-write";
import { titleFromFile, titleKeyFor } from "@ground/core/files/names";
import { splitFrontMatter } from "@ground/core/files/note-text";
import { isInTrash, stemOf } from "@ground/core/files/paths";
import {
	type DatabaseSchema,
	databaseSchemaSchema,
	defaultDatabaseSchema,
} from "@ground/core/model/database";
import { ORIGIN_FILE } from "@ground/core/model/events";
import type { PageKind, PageMeta } from "@ground/core/model/page";
import { type View, viewsOf, viewToFrontMatter } from "@ground/core/model/view";
import { readValue, replaceValue, sameValue } from "@ground/core/yjs/content";
import {
	readSchema,
	readViews,
	writeSchema,
	writeViews,
} from "@ground/core/yjs/database";
import {
	readMeta,
	readProps,
	replaceProps,
	writeMeta,
} from "@ground/core/yjs/layout";
import {
	type PageFile,
	readPageFile,
	writePageFile,
} from "@ground/markdown/page-file";
import type { Doc } from "yjs";
import { fromUtf8, utf8 } from "./bytes";
import type { FileStat } from "./folder-disk";

/** A note file this large is not read: it is a mistake, and would hold everything up. */
export const MAX_NOTE_BYTES = 8 * 1024 * 1024;

const BOM = "\uFEFF";
const ANY_LINE_END = /\r\n?/g;
const LF = /\n/g;

/** A note file as text, or why it cannot be read as one. */
export type NoteText =
	| { id: string | null; text: string }
	| { problem: string };

/** Reads only as much of a note as tells which page it is. */
export const noteText = (bytes: Uint8Array): NoteText => {
	let text: string;
	try {
		text = fromUtf8(bytes);
	} catch {
		return { problem: "This file is not UTF-8 text" };
	}
	const { yaml } = splitFrontMatter(text.replace(ANY_LINE_END, "\n"));
	const { meta, valid } = parseFrontMatter(yaml);
	if (!valid) {
		return { problem: "The properties at the top of this file have a mistake" };
	}
	// Decoding drops the byte order mark; it goes back on, so it can be written back.
	const marked = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
	return { id: meta.id, text: marked ? `${BOM}${text}` : text };
};

/** The schema and views in a note's `database` key. */
const databaseOf = (raw: JsonValue) => {
	const schema = databaseSchemaSchema.safeParse(raw);
	return {
		schema: schema.success ? schema.data : defaultDatabaseSchema(),
		views: viewsOf(raw),
	};
};

export const isoOf = (time: number): string => new Date(time).toISOString();

/** Where a note is and which page it is, for writing it into its doc. */
export interface NotePlace {
	/** The title the file said before; the doc's title changes only when the file's does. */
	formerTitle: string | null;
	id: string;
	/** The new parent, or undefined when the file did not change folders. */
	parentId?: string | null;
	path: string;
	stat: FileStat;
	/** Set when the file moved into or out of the trash. */
	trashedAt?: string | null;
}

/** What a page's doc says when nothing else is known. */
const metaFor = (
	{ id, parentId, path, stat, trashedAt }: NotePlace,
	kind: PageKind,
	title: string
): PageMeta => ({
	cover: null,
	created: isoOf(stat.born || stat.mtime),
	favorite: false,
	icon: null,
	id,
	kind,
	order: null,
	parentId: parentId ?? null,
	template: false,
	title,
	trashedAt: trashedAt ?? (isInTrash(path) ? isoOf(stat.mtime) : null),
	updated: isoOf(stat.mtime),
});

/** The fields of a doc's meta that a change of place sets. */
const placeMeta = ({ parentId, trashedAt }: NotePlace): Partial<PageMeta> => ({
	...(parentId === undefined ? {} : { parentId }),
	...(trashedAt === undefined ? {} : { trashedAt }),
});

/**
 * Writes what a note file says into its doc, touching only what differs. `text` is null when only
 * the file's place changed. Returns the title the file says.
 */
export const noteIntoDoc = (
	doc: Doc,
	text: string | null,
	place: NotePlace
): string => {
	const stem = stemOf(place.path);
	const had = readMeta(doc);
	if (text === null) {
		// A renamed file takes its name as the title, unless `title:` still fits it.
		const title = titleFromFile(stem, place.formerTitle);
		writeMeta(
			doc,
			{
				...placeMeta(place),
				...(title === place.formerTitle ? {} : { title }),
			},
			ORIGIN_FILE
		);
		return title;
	}
	const note = readPageFile(text, { stem });
	const { meta } = note.frontMatter;
	const title = note.title ?? stem;
	const kind: PageKind = meta.database === null ? "page" : "database";
	const fresh = metaFor(place, kind, title);
	doc.transact(() => {
		writeMeta(
			doc,
			{
				...(had ? placeMeta(place) : fresh),
				...(title === place.formerTitle ? {} : { title }),
				cover: meta.cover,
				created: meta.created ?? had?.created ?? fresh.created,
				favorite: meta.favorite,
				icon: meta.icon,
				kind,
				order: meta.order,
				template: meta.template,
				updated: fresh.updated,
			},
			ORIGIN_FILE
		);
		replaceProps(doc, note.frontMatter.props, ORIGIN_FILE);
		replaceValue(doc, note.value, ORIGIN_FILE);
		if (meta.database !== null) {
			const { schema, views } = databaseOf(meta.database);
			writeSchema(doc, schema, ORIGIN_FILE);
			writeViews(doc, views, ORIGIN_FILE);
		}
	}, ORIGIN_FILE);
	return title;
};

/** Writes a folder's name and place into its doc. */
export const folderIntoDoc = (doc: Doc, place: NotePlace): string => {
	const title = stemOf(place.path);
	const had = readMeta(doc);
	writeMeta(
		doc,
		{
			...(had ? placeMeta(place) : metaFor(place, "folder", title)),
			...(title === place.formerTitle ? {} : { title }),
			kind: "folder",
		},
		ORIGIN_FILE
	);
	return title;
};

/** The `database` key for a doc: as it was written when it still says the same. */
const databaseKey = (
	schema: DatabaseSchema,
	views: View[],
	raw: JsonValue | null
): JsonValue => {
	if (raw !== null) {
		const had = databaseOf(raw);
		if (jsonEqual(had.schema, schema) && jsonEqual(had.views, views)) {
			return raw;
		}
	}
	return JSON.parse(
		JSON.stringify({ ...schema, views: views.map(viewToFrontMatter) })
	) as JsonValue;
};

/** The note with other front matter and the body exactly as it was typed. */
const withFrontMatter = (
	text: string,
	previous: PageFile,
	yaml: string | null
): string => {
	const unmarked = previous.bom ? text.slice(BOM.length) : text;
	const { body } = splitFrontMatter(unmarked.replace(ANY_LINE_END, "\n"));
	const joined = joinFrontMatter(yaml, body);
	const lined =
		previous.lineEnding === "\r\n" ? joined.replace(LF, "\r\n") : joined;
	return previous.bom ? `${BOM}${lined}` : lined;
};

/** What a page's file should hold, and what it then says. */
export interface NoteWrite {
	bytes: Uint8Array;
	/** The `id:` in the file. */
	fileId: string | null;
	/** The same as what was there: nothing to write. */
	same: boolean;
	title: string;
}

/**
 * The file for a doc. With the file as it is now, everything the doc did not change stays as it was
 * typed: the body, the order of the keys, comments, line ends.
 */
export const docToNote = (
	doc: Doc,
	meta: PageMeta,
	stem: string,
	text: string | null
): NoteWrite => {
	const previous = text === null ? null : readPageFile(text, { stem });
	const had = previous?.frontMatter.meta ?? null;
	const wanted: NoteMeta = {
		cover: meta.cover,
		created: had ? had.created : meta.created,
		database:
			meta.kind === "database"
				? databaseKey(readSchema(doc), readViews(doc), had?.database ?? null)
				: null,
		favorite: meta.favorite,
		icon: meta.icon,
		id: had ? had.id : meta.id,
		order: meta.order,
		template: meta.template,
		title:
			had?.title && previous?.title === meta.title
				? had.title
				: titleKeyFor(meta.title, stem),
	};
	const title = titleFromFile(stem, wanted.title);
	const props = readProps(doc) as Record<string, JsonValue>;
	const value = readValue(doc);
	if (text !== null && previous && had) {
		const sameBody = sameValue(value, previous.value);
		if (
			sameBody &&
			jsonEqual(wanted, had) &&
			jsonEqual(props, previous.frontMatter.props)
		) {
			return { bytes: utf8(text), fileId: had.id, same: true, title };
		}
		const stamped: NoteMeta = {
			...wanted,
			created: wanted.created ?? meta.created,
			id: wanted.id ?? meta.id,
		};
		const next = sameBody
			? withFrontMatter(
					text,
					previous,
					writeFrontMatter(previous.frontMatter, stamped, props)
				)
			: writePageFile({ meta: stamped, props, value }, { previous });
		const same = next === text;
		return { bytes: utf8(next), fileId: stamped.id, same, title };
	}
	const next = writePageFile({ meta: wanted, props, value });
	return { bytes: utf8(next), fileId: wanted.id, same: false, title };
};
