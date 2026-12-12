import { isMap, isScalar, type Node, parseDocument } from "yaml";
import { isValidId } from "../model/ids";
import {
	type Cover,
	isGroundKey,
	isoDateTimeSchema,
	PAGE_COLORS,
	type PageColor,
} from "../model/page";
import { workspacePath } from "./paths";

/**
 * Front matter, per docs/format.md "Front matter": the YAML between `---`
 * lines at the top of a note. Ground keys are parsed into `NoteMeta`; every
 * other key is a property, kept as plain JSON.
 */

export type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| { [key: string]: JsonValue };

export type Props = Record<string, JsonValue>;

/** The Ground keys of a note, each at its default when the key is absent or invalid. */
export interface NoteMeta {
	cover: Cover | null;
	/** ISO 8601 date time with offset, written when Ground creates the note. */
	created: string | null;
	/** The `database` key (schema and views) as plain JSON; null on other notes. */
	database: JsonValue | null;
	favorite: boolean;
	/** An emoji, or a workspace path to an image. */
	icon: string | null;
	id: string | null;
	order: string | null;
	template: boolean;
	/** The exact title, when the file name cannot hold it. */
	title: string | null;
}

export interface FrontMatter {
	meta: NoteMeta;
	props: Props;
	/** The YAML as written, without the `---` lines; null when the note has none. */
	source: string | null;
	/** False when the YAML does not parse to a map: it is then kept as written and never edited. */
	valid: boolean;
}

export interface SplitNote {
	body: string;
	/** The YAML between the `---` lines, null when there is no front matter. */
	yaml: string | null;
}

export const DEFAULT_COVER_POSITION = 0.5;

const OPEN = "---\n";
const CLOSE_LINE = /^---[ \t]*$/;
const COLORS: ReadonlySet<string> = new Set(PAGE_COLORS);
const PATH_SEPARATOR = /[/\\]/;
const TAG_SEPARATORS = /[,\s]+/;
const LEADING_HASH = /^#/;

export const emptyNoteMeta = (): NoteMeta => ({
	cover: null,
	created: null,
	database: null,
	favorite: false,
	icon: null,
	id: null,
	order: null,
	template: false,
	title: null,
});

/**
 * Splits a note (with `\n` line endings) into its front matter YAML and its
 * body. Front matter opens with `---` on the first line and closes with the
 * next `---` line; without a closing line the whole note is body.
 */
export const splitFrontMatter = (text: string): SplitNote => {
	if (!text.startsWith(OPEN)) {
		return { body: text, yaml: null };
	}
	let at = OPEN.length;
	while (at <= text.length) {
		const end = text.indexOf("\n", at);
		const lineEnd = end === -1 ? text.length : end;
		if (CLOSE_LINE.test(text.slice(at, lineEnd))) {
			return {
				body: end === -1 ? "" : text.slice(end + 1),
				yaml: text.slice(OPEN.length, at),
			};
		}
		if (end === -1) {
			break;
		}
		at = end + 1;
	}
	return { body: text, yaml: null };
};

/** A note from its front matter YAML (or null for none) and body. */
export const joinFrontMatter = (yaml: string | null, body: string): string => {
	if (yaml === null) {
		return body;
	}
	const block = yaml === "" || yaml.endsWith("\n") ? yaml : `${yaml}\n`;
	return `${OPEN}${block}---\n${body}`;
};

/** A scalar's text as written, so `order: 10` and `id: 0123` keep their digits. */
const scalarText = (node: unknown): string | null => {
	if (!isScalar(node) || node.value === null) {
		return null;
	}
	if (typeof node.value === "string") {
		return node.value;
	}
	return node.type === "PLAIN" && node.source !== undefined
		? node.source
		: String(node.value);
};

const nonEmpty = (value: string | null): string | null =>
	value === null || value.trim() === "" ? null : value;

/**
 * Notes for the editor renderer, which will show these values and Plate content:
 * - An icon without a path separator is text only (an emoji or an icon name), never a `src` or
 *   `href`; only a value that `workspacePath` accepts is an image.
 * - Link and media URLs in Plate values must be limited to `http:`, `https:`, `mailto:` and
 *   workspace paths.
 * - If math is rendered, KaTeX must be 0.18.2 or later.
 */
const readIcon = (value: string | null): string | null => {
	const icon = nonEmpty(value);
	if (icon === null || !PATH_SEPARATOR.test(icon)) {
		return icon;
	}
	return workspacePath(icon);
};

/**
 * A cover is a page color or a workspace path, never a URL; the renderer rules on `readIcon`
 * apply to it too.
 */
const readCover = (value: string | null, position: unknown): Cover | null => {
	const cover = nonEmpty(value)?.trim() ?? null;
	if (cover === null) {
		return null;
	}
	if (COLORS.has(cover)) {
		return { color: cover as PageColor, kind: "color" };
	}
	const src = workspacePath(cover);
	if (src === null) {
		return null;
	}
	const offsetY =
		typeof position === "number" && position >= 0 && position <= 1
			? position
			: DEFAULT_COVER_POSITION;
	return { kind: "image", offsetY, src };
};

const readCreated = (value: string | null): string | null =>
	value !== null && isoDateTimeSchema.safeParse(value).success ? value : null;

/** The Ground keys from a parsed map, by their exact lowercase names. */
const readMeta = (
	nodes: ReadonlyMap<string, unknown>,
	values: Readonly<Record<string, unknown>>
): NoteMeta => {
	const id = scalarText(nodes.get("id"));
	const { database } = values;
	return {
		cover: readCover(scalarText(nodes.get("cover")), values["cover-position"]),
		created: readCreated(scalarText(nodes.get("created"))),
		database:
			database === undefined || database === null
				? null
				: (database as JsonValue),
		favorite: values.favorite === true,
		icon: readIcon(scalarText(nodes.get("icon"))),
		id: isValidId(id) ? id : null,
		order: nonEmpty(scalarText(nodes.get("order"))),
		template: values.template === true,
		title: nonEmpty(scalarText(nodes.get("title"))),
	};
};

const invalid = (source: string): FrontMatter => ({
	meta: emptyNoteMeta(),
	props: {},
	source,
	valid: false,
});

/** Parses front matter YAML; a note without front matter gives defaults and no props. */
export const parseFrontMatter = (yaml: string | null): FrontMatter => {
	if (yaml === null) {
		return { meta: emptyNoteMeta(), props: {}, source: null, valid: true };
	}
	const doc = parseDocument(yaml);
	if (doc.errors.length > 0) {
		return invalid(yaml);
	}
	if (doc.contents === null) {
		return { meta: emptyNoteMeta(), props: {}, source: yaml, valid: true };
	}
	if (!isMap(doc.contents)) {
		return invalid(yaml);
	}
	const nodes = new Map<string, Node | null>();
	for (const pair of doc.contents.items) {
		const key = isScalar(pair.key) ? String(pair.key.value) : null;
		if (key !== null) {
			nodes.set(key, pair.value as Node | null);
		}
	}
	const values = (doc.toJS() ?? {}) as Record<string, unknown>;
	const props: Props = {};
	for (const [key, value] of Object.entries(values)) {
		if (!isGroundKey(key)) {
			props[key] = (value ?? null) as JsonValue;
		}
	}
	return { meta: readMeta(nodes, values), props, source: yaml, valid: true };
};

/** Ground keys in the order they are written, with their values; undefined means "do not write". */
export const metaEntries = (
	meta: NoteMeta
): [key: string, value: JsonValue | undefined][] => {
	const { cover } = meta;
	const image = cover?.kind === "image" ? cover : null;
	return [
		["id", meta.id ?? undefined],
		["title", meta.title ?? undefined],
		["icon", meta.icon ?? undefined],
		["cover", cover?.kind === "color" ? cover.color : image?.src],
		[
			"cover-position",
			image && image.offsetY !== DEFAULT_COVER_POSITION
				? image.offsetY
				: undefined,
		],
		["favorite", meta.favorite ? true : undefined],
		["template", meta.template ? true : undefined],
		["order", meta.order ?? undefined],
		["created", meta.created ?? undefined],
		["database", meta.database ?? undefined],
	];
};

/** Tags from the `tags` property: a list or a comma or space separated string, without `#`. */
export const tagsOf = (props: Props): string[] => {
	const raw = props.tags;
	let items: JsonValue[] = [];
	if (Array.isArray(raw)) {
		items = raw;
	} else if (typeof raw === "string") {
		items = raw.split(TAG_SEPARATORS);
	}
	const tags: string[] = [];
	for (const item of items) {
		const tag =
			typeof item === "string" ? item.trim().replace(LEADING_HASH, "") : "";
		if (tag !== "" && !tags.includes(tag)) {
			tags.push(tag);
		}
	}
	return tags;
};
