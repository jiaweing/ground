import { TITLE_PROPERTY_ID } from "../model/database";
import type { JsonValue } from "./front-matter";
import { nameForTitle, nameKey } from "./names";
import {
	type ColumnType,
	cellValue,
	columnType,
	propertyDef,
} from "./notion-database";
import { dirname, joinPath, NOTE_EXT } from "./paths";

/**
 * Notion's export zip ("Markdown & CSV") as Ground pages (docs/plan.md,
 * Notion import). Notion names every page `Title <32 hex id>.md` and its
 * subpages folder `Title <id>/`; Ground names them `Title.md` and `Title/`.
 * So this strips the ids, keeps the nesting, rewrites the links, turns
 * `<aside>` callouts into `> [!note]` and turns each database CSV into a
 * Ground database (docs/format.md, Databases): a note whose front matter
 * holds the properties, and one row note per CSV row holding its values.
 */

/** One file of the export. `text` is set for `.md` and `.csv` files. */
export interface NotionSource {
	path: string;
	text?: string;
}

/** One file to write: `text` when converted, else the bytes of `from` as they are. */
export interface NotionFile {
	from: string;
	path: string;
	text?: string;
}

export interface NotionImport {
	/** The database notes made from CSVs. */
	databases: string[];
	files: NotionFile[];
	pages: number;
	/** The names at the top of the result (a page's stem or a folder), in order. */
	top: string[];
}

/** `Title 0123…cdef`, `Title 0123…cdef.md`, `Tasks 0123…cdef_all.csv`. */
const NOTION_NAME = /^(?:(.*?)\s+)?([0-9a-f]{32})(_all)?(\.(?:md|csv))?$/i;
const NOTION_URL_ID = /([0-9a-f]{32})(?:[?#].*)?$/i;
const NOTION_HOST = /^https?:\/\/(?:www\.)?notion\.(?:so|site)\//i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const LINK = /(!?\[(?:[^\]\\]|\\.)*\])\(<?([^)\s>]+)>?\)/g;
const HEADING = /^#\s+(.+?)\s*#*\s*$/;
const PROPERTY = /^([^:\n]{1,100}?):\s(.*)$/;
const ASIDE = /<aside>\s*([\s\S]*?)\s*<\/aside>/g;
const LEADING_EMOJI =
	/^\p{Extended_Pictographic}(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|\u200D)*\s*/u;
const BOM = /^\uFEFF/;
const NEWLINES = /\r\n?/g;
const PLAIN_KEY = /^[\p{L}\p{N}_][\p{L}\p{N} _-]*$/u;
const OPEN_PAREN = /\(/g;
const CLOSE_PAREN = /\)/g;

/** Front matter keys Ground reads itself (docs/format.md); a Notion property with one of these names gets a prefix. */
const RESERVED = new Set([
	"id",
	"title",
	"icon",
	"cover",
	"cover-position",
	"favorite",
	"template",
	"order",
	"created",
	"database",
	"tags",
	"aliases",
]);

interface NotionName {
	all: boolean;
	base: string;
	ext: "" | ".md" | ".csv";
	id: string;
}

const parseName = (segment: string): NotionName | null => {
	const match = NOTION_NAME.exec(segment);
	if (!match) {
		return null;
	}
	return {
		all: Boolean(match[3]),
		base: (match[1] ?? "").trim() || "Untitled",
		ext: (match[4]?.toLowerCase() ?? "") as NotionName["ext"],
		id: (match[2] ?? "").toLowerCase(),
	};
};

/** True when the paths look like a Notion export: at least one page named with a Notion id. */
export const isNotionExport = (paths: Iterable<string>): boolean => {
	for (const path of paths) {
		const name = path.slice(path.lastIndexOf("/") + 1);
		if (parseName(name)?.ext === ".md") {
			return true;
		}
	}
	return false;
};

const decode = (value: string): string => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

const normalize = (path: string): string => {
	const parts: string[] = [];
	for (const segment of path.split("/")) {
		if (segment === "..") {
			parts.pop();
		} else if (segment !== "." && segment !== "") {
			parts.push(segment);
		}
	}
	return parts.join("/");
};

/** The path from folder `from` to `to`, with `../` where needed. */
const relative = (from: string, to: string): string => {
	const a = from === "" ? [] : from.split("/");
	const b = to.split("/");
	let same = 0;
	while (same < a.length && same < b.length - 1 && a[same] === b[same]) {
		same += 1;
	}
	return [...a.slice(same).map(() => ".."), ...b.slice(same)].join("/");
};

/** Each segment URL-encoded, so the link works in any Markdown editor. */
const encode = (path: string): string =>
	path
		.split("/")
		.map((part) =>
			encodeURIComponent(part)
				.replace(OPEN_PAREN, "%28")
				.replace(CLOSE_PAREN, "%29")
		)
		.join("/");

const clean = (text: string): string =>
	text.replace(BOM, "").replace(NEWLINES, "\n");

/** The page title from the first `# Title` line, if the file starts with one. */
const headingOf = (text: string): string | null => {
	const first = clean(text)
		.split("\n")
		.find((line) => line.trim() !== "");
	const match = first ? HEADING.exec(first) : null;
	return match?.[1]?.trim() || null;
};

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes. */
export const parseCsv = (text: string): string[][] => {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	const input = clean(text);
	for (let index = 0; index < input.length; index += 1) {
		const char = input[index];
		if (quoted) {
			if (char === '"' && input[index + 1] === '"') {
				field += '"';
				index += 1;
			} else if (char === '"') {
				quoted = false;
			} else {
				field += char;
			}
		} else if (char === '"') {
			quoted = true;
		} else if (char === ",") {
			row.push(field);
			field = "";
		} else if (char === "\n") {
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else {
			field += char;
		}
	}
	if (field !== "" || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter((cells) => cells.some((value) => value.trim() !== ""));
};

/** A Notion property's name in Ground: one of Ground's own keys gets a prefix. */
const propName = (key: string): string =>
	RESERVED.has(key.toLowerCase()) ? `Notion ${key}` : key;

const yamlKey = (name: string): string =>
	PLAIN_KEY.test(name) ? name : JSON.stringify(name);

/** Front matter: Ground's own `title` and `database`, then the row values. */
const frontMatter = (
	title: string | null,
	values: readonly [string, JsonValue][],
	database?: JsonValue
): string => {
	const lines = [
		...(title ? [`title: ${JSON.stringify(title)}`] : []),
		...(database ? [`database: ${JSON.stringify(database)}`] : []),
		...values.map(
			([name, value]) => `${yamlKey(name)}: ${JSON.stringify(value)}`
		),
	];
	return lines.length === 0 ? "" : `---\n${lines.join("\n")}\n---\n`;
};

/** `<aside>💡 Text</aside>` to a note callout, the icon dropped. */
const callouts = (body: string): string =>
	body.replace(ASIDE, (_whole, inner: string) => {
		const lines = inner.replace(LEADING_EMOJI, "").trim().split("\n");
		return [
			"> [!note]",
			...lines.map((line) => (line ? `> ${line}` : ">")),
		].join("\n");
	});

/** Plain code-unit order, the same on every machine. */
const byPath = (a: string, b: string): number => {
	if (a === b) {
		return 0;
	}
	return a < b ? -1 : 1;
};

const basenameOf = (path: string): string =>
	path.slice(path.lastIndexOf("/") + 1);

const nameOf = (path: string): NotionName | null => parseName(basenameOf(path));

const stemOfPath = (path: string): string => {
	const name = basenameOf(path);
	return name.toLowerCase().endsWith(NOTE_EXT)
		? name.slice(0, -NOTE_EXT.length)
		: name;
};

/** The top-level name a converted file belongs to, matching `NotionImport.top`. */
export const topNameOf = (path: string): string => {
	const first = path.split("/")[0] ?? "";
	return path.includes("/") || !first.toLowerCase().endsWith(NOTE_EXT)
		? first
		: first.slice(0, -NOTE_EXT.length);
};

/** A database exports as `Tasks <id>.csv` and, in newer exports, `Tasks <id>_all.csv` too: keep the `_all` one. */
const dropCsvTwins = (
	sources: readonly NotionSource[]
): readonly NotionSource[] => {
	const withAll = new Set<string>();
	for (const source of sources) {
		const name = nameOf(source.path);
		if (name?.ext === ".csv" && name.all) {
			withAll.add(`${dirname(source.path)}/${name.id}`);
		}
	}
	return sources.filter((source) => {
		const name = nameOf(source.path);
		return !(
			name?.ext === ".csv" &&
			!name.all &&
			withAll.has(`${dirname(source.path)}/${name.id}`)
		);
	});
};

/** Titles by id: a page's own `# Title` beats its file name, which Notion shortens. */
const titlesById = (sources: readonly NotionSource[]): Map<string, string> => {
	const titles = new Map<string, string>();
	for (const source of sources) {
		const name = nameOf(source.path);
		if (name?.ext === ".md" && source.text !== undefined) {
			titles.set(name.id, headingOf(source.text) ?? name.base);
		} else if (name?.ext === ".csv" && !titles.has(name.id)) {
			titles.set(name.id, name.base);
		}
	}
	return titles;
};

interface Named {
	stem: string;
	title: string;
}

/** New names, one per Notion id per folder, unique among their siblings. */
const makeNamer = (titles: ReadonlyMap<string, string>) => {
	const names = new Map<string, Named>();
	const siblings = new Map<string, string[]>();
	const takenIn = (parent: string): string[] => {
		let taken = siblings.get(parent);
		if (!taken) {
			taken = [];
			siblings.set(parent, taken);
		}
		return taken;
	};
	return {
		/** A folder without an id keeps its name; later names avoid it. */
		keep: (newParent: string, segment: string): void => {
			const taken = takenIn(newParent);
			if (!taken.some((stem) => nameKey(stem) === nameKey(segment))) {
				taken.push(segment);
			}
		},
		name: (oldParent: string, newParent: string, notion: NotionName): Named => {
			const key = `${oldParent}/${notion.id}`;
			let named = names.get(key);
			if (!named) {
				const taken = takenIn(newParent);
				named = nameForTitle(titles.get(notion.id) ?? notion.base, taken);
				taken.push(named.stem);
				names.set(key, named);
			}
			return named;
		},
	};
};

type Namer = ReturnType<typeof makeNamer>;

interface Planned {
	/** The folder this file was in, in the export. */
	oldDir: string;
	/** The id key of the folder it was in: rows of a database share their CSV's key. */
	parentKey: string;
	path: string;
	source: NotionSource;
	title: string | null;
}

interface Layout {
	/** New paths by Notion id. */
	idPaths: Map<string, string>;
	/** New paths by export path. */
	pathMap: Map<string, string>;
	planned: Planned[];
}

const planSource = (
	source: NotionSource,
	namer: Namer,
	idPaths: Map<string, string>
): Planned => {
	const folders = source.path.split("/");
	const file = folders.pop() ?? "";
	let oldDir = "";
	let newDir = "";
	let parentKey = "";
	for (const segment of folders) {
		const notion = parseName(segment);
		parentKey = `${oldDir}/${notion?.id ?? segment}`;
		let next = segment;
		if (notion) {
			next = namer.name(oldDir, newDir, notion).stem;
		} else {
			namer.keep(newDir, segment);
		}
		oldDir = joinPath(oldDir, segment);
		newDir = joinPath(newDir, next);
	}
	const notion = parseName(file);
	if (!notion || notion.ext === "") {
		return {
			oldDir,
			parentKey,
			path: joinPath(newDir, file),
			source,
			title: null,
		};
	}
	const named = namer.name(oldDir, newDir, notion);
	const path = joinPath(newDir, `${named.stem}${NOTE_EXT}`);
	idPaths.set(notion.id, path);
	const title = named.title === named.stem ? null : named.title;
	return { oldDir, parentKey, path, source, title };
};

const planPaths = (
	sources: readonly NotionSource[],
	titles: ReadonlyMap<string, string>
): Layout => {
	const namer = makeNamer(titles);
	const layout: Layout = {
		idPaths: new Map(),
		pathMap: new Map(),
		planned: [],
	};
	const sorted = [...sources].sort((a, b) => byPath(a.path, b.path));
	for (const source of sorted) {
		const item = planSource(source, namer, layout.idPaths);
		layout.pathMap.set(source.path, item.path);
		layout.planned.push(item);
	}
	return layout;
};

/** Where a link in the export points now, or null to leave it as it is. */
const resolveLink = (
	target: string,
	oldDir: string,
	layout: Layout
): { hash: string; path: string } | null => {
	if (NOTION_HOST.test(target)) {
		const id = NOTION_URL_ID.exec(target.split("?")[0] ?? "")?.[1];
		const path = id ? layout.idPaths.get(id.toLowerCase()) : undefined;
		return path ? { hash: "", path } : null;
	}
	if (SCHEME.test(target) || target.startsWith("#")) {
		return null;
	}
	const at = target.indexOf("#");
	const bare = at === -1 ? target : target.slice(0, at);
	const resolved = normalize(joinPath(oldDir, decode(bare)));
	const id = nameOf(resolved)?.id;
	// A link to a CSV that was dropped for its `_all` twin finds the page by id.
	const path =
		layout.pathMap.get(resolved) ?? (id ? layout.idPaths.get(id) : undefined);
	return path ? { hash: at === -1 ? "" : target.slice(at), path } : null;
};

const relink = (text: string, item: Planned, layout: Layout): string =>
	text.replace(LINK, (whole, label: string, target: string) => {
		const link = resolveLink(target, item.oldDir, layout);
		return link
			? `${label}(${encode(relative(dirname(item.path), link.path))}${link.hash})`
			: whole;
	});

const dropBlankLines = (lines: string[]): void => {
	while (lines[0]?.trim() === "") {
		lines.shift();
	}
};

/** A row page's `Key: Value` lines under its title, taken off the lines. */
const takeProperties = (lines: string[]): [string, string][] => {
	const props: [string, string][] = [];
	while (lines[0] && PROPERTY.test(lines[0])) {
		const match = PROPERTY.exec(lines.shift() ?? "");
		if (match?.[1]) {
			props.push([match[1].trim(), match[2] ?? ""]);
		}
	}
	dropBlankLines(lines);
	return props;
};

interface Column {
	index: number;
	kind: { includeTime: boolean; type: ColumnType };
	/** The property name in Ground. */
	name: string;
	/** The column name in Notion. */
	source: string;
}

interface Database {
	columns: Column[];
	path: string;
	/** CSV rows by the `nameKey` of their title. */
	rows: Map<string, string[]>;
	schema: JsonValue;
	/** Row titles in CSV order. */
	titles: string[];
}

/** A database CSV as a schema: the first column is the title, the others typed from their values. */
const readDatabase = (item: Planned): Database => {
	const [header = [], ...cells] = parseCsv(item.source.text ?? "");
	const titleName = header[0]?.trim() || "Name";
	const taken = new Set([titleName.toLowerCase()]);
	const columns: Column[] = [];
	const properties: JsonValue[] = [
		{ id: TITLE_PROPERTY_ID, name: titleName, type: "title" },
	];
	for (const [index, key] of header.entries()) {
		if (index === 0) {
			continue;
		}
		const source = key.trim() || `Column ${index + 1}`;
		const base = propName(source);
		let name = base;
		for (let count = 2; taken.has(name.toLowerCase()); count += 1) {
			name = `${base} ${count}`;
		}
		taken.add(name.toLowerCase());
		const raw = cells.map((row) => row[index] ?? "");
		const kind = columnType(name, raw);
		properties.push(propertyDef(`p${index}`, name, raw, kind));
		columns.push({ index, kind, name, source });
	}
	const rows = new Map<string, string[]>();
	const titles: string[] = [];
	for (const row of cells) {
		const title = (row[0] ?? "").trim();
		if (title && !rows.has(nameKey(title))) {
			rows.set(nameKey(title), row);
			titles.push(title);
		}
	}
	return {
		columns,
		path: item.path,
		rows,
		schema: {
			properties,
			views: [{ id: "table", name: "Table", type: "table" }],
		},
		titles,
	};
};

/**
 * A row's values in column order: its CSV cells, typed, or its own
 * `Key: Value` lines when the CSV has no row for it. Lines for no column
 * stay as text.
 */
const rowValues = (
	database: Database,
	title: string,
	lines: readonly [string, string][]
): [string, JsonValue][] => {
	const cells = database.rows.get(nameKey(title));
	const own = new Map(lines.map(([key, value]) => [key.toLowerCase(), value]));
	const values: [string, JsonValue][] = [];
	for (const column of database.columns) {
		const raw = cells
			? (cells[column.index] ?? "")
			: (own.get(column.source.toLowerCase()) ?? "");
		const value = cellValue(raw, column.kind);
		if (value !== undefined) {
			values.push([column.name, value]);
		}
	}
	const known = new Set(
		database.columns.map((column) => column.source.toLowerCase())
	);
	for (const [key, raw] of lines) {
		if (!known.has(key.toLowerCase()) && raw.trim() !== "") {
			values.push([propName(key), raw.trim()]);
		}
	}
	return values;
};

const rowTitle = (item: Planned): string =>
	(item.source.text ? headingOf(item.source.text) : null) ??
	stemOfPath(item.path);

const pageText = (
	item: Planned,
	layout: Layout,
	row: Database | undefined,
	database: Database | undefined
): string => {
	const lines = clean(item.source.text ?? "").split("\n");
	dropBlankLines(lines);
	if (lines[0] && HEADING.test(lines[0])) {
		lines.shift();
		dropBlankLines(lines);
	}
	const values = row
		? rowValues(row, rowTitle(item), takeProperties(lines))
		: [];
	const rest = relink(callouts(lines.join("\n")), item, layout).trimEnd();
	const head = frontMatter(item.title, values, database?.schema);
	return `${head}${rest ? `${rest}\n` : ""}`;
};

/** Row notes for the CSV rows the export has no page for. */
const missingRows = (
	database: Database,
	texts: ReadonlyMap<string, string>,
	rowKeys: ReadonlySet<string>
): [string, string][] => {
	const folder = database.path.slice(0, -NOTE_EXT.length);
	const siblings = [...texts.keys()]
		.filter((path) => dirname(path) === folder)
		.map(stemOfPath);
	const made: [string, string][] = [];
	for (const title of database.titles) {
		if (!rowKeys.has(nameKey(title))) {
			const named = nameForTitle(title, siblings);
			siblings.push(named.stem);
			made.push([
				joinPath(folder, `${named.stem}${NOTE_EXT}`),
				frontMatter(
					named.title === named.stem ? null : named.title,
					rowValues(database, title, [])
				),
			]);
		}
	}
	return made;
};

const topNames = (files: readonly NotionFile[]): string[] => {
	const top: string[] = [];
	for (const file of files) {
		const name = topNameOf(file.path);
		if (!top.some((seen) => nameKey(seen) === nameKey(name))) {
			top.push(name);
		}
	}
	return top;
};

/** Databases by the id key of their rows' folder, and by note path. */
const databasesOf = (planned: readonly Planned[]) => {
	const byKey = new Map<string, Database>();
	const notes = new Map<string, Database>();
	for (const item of planned) {
		const name = nameOf(item.source.path);
		if (name?.ext === ".csv" && item.source.text !== undefined) {
			const database = readDatabase(item);
			byKey.set(`${item.oldDir}/${name.id}`, database);
			notes.set(item.path, database);
		}
	}
	return { byKey, notes };
};

/** Notes which rows of a database already have a page. */
const addRowKey = (
	rowKeys: Map<Database, Set<string>>,
	database: Database,
	item: Planned
) => {
	const keys = rowKeys.get(database) ?? new Set<string>();
	keys.add(nameKey(rowTitle(item)));
	rowKeys.set(database, keys);
};

/**
 * The export as Ground files. Paths are relative to the export's root; the
 * caller places them in the workspace (planImport).
 */
export const fromNotion = (sources: readonly NotionSource[]): NotionImport => {
	const kept = dropCsvTwins(sources);
	const layout = planPaths(kept, titlesById(kept));
	const { byKey, notes } = databasesOf(layout.planned);

	const texts = new Map<string, string>();
	const rowKeys = new Map<Database, Set<string>>();
	const files: NotionFile[] = [];
	for (const item of layout.planned) {
		const name = nameOf(item.source.path);
		if (item.source.text === undefined || !name) {
			files.push({ from: item.source.path, path: item.path });
		} else if (name.ext === ".md") {
			const row = byKey.get(item.parentKey);
			if (row) {
				addRowKey(rowKeys, row, item);
			}
			texts.set(item.path, pageText(item, layout, row, notes.get(item.path)));
		} else if (name.ext !== ".csv") {
			files.push({ from: item.source.path, path: item.path });
		}
	}
	// A database without a page of its own still gets its note.
	for (const item of layout.planned) {
		const database = notes.get(item.path);
		if (database && !texts.has(item.path)) {
			texts.set(item.path, frontMatter(item.title, [], database.schema));
		}
	}
	for (const database of notes.values()) {
		const keys = rowKeys.get(database) ?? new Set<string>();
		for (const [path, text] of missingRows(database, texts, keys)) {
			texts.set(path, text);
		}
	}
	for (const [path, text] of texts) {
		files.push({ from: path, path, text });
	}
	files.sort((a, b) => byPath(a.path, b.path));
	return {
		databases: [...notes.keys()],
		files,
		pages: texts.size,
		top: topNames(files),
	};
};
