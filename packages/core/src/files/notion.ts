import { nameForTitle, nameKey } from "./names";
import { dirname, joinPath, NOTE_EXT } from "./paths";

/**
 * Notion's export zip ("Markdown & CSV") as Ground pages (docs/plan.md,
 * Notion import). Notion names every page `Title <32 hex id>.md` and its
 * subpages folder `Title <id>/`; Ground names them `Title.md` and `Title/`.
 * So this strips the ids, keeps the nesting, rewrites the links, turns
 * `<aside>` callouts into `> [!note]`, moves a row's properties into front
 * matter and turns each database CSV into a page with the rows as a table.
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
	/** The pages made from database CSVs. */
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
const LINE_BREAKS = /\s*\n\s*/g;
const PIPE = /\|/g;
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

const yamlKey = (key: string): string => {
	const safe = RESERVED.has(key.toLowerCase()) ? `Notion ${key}` : key;
	return PLAIN_KEY.test(safe) ? safe : JSON.stringify(safe);
};

/** Front matter: Ground's own `title`, then the Notion properties. */
const frontMatter = (
	title: string | null,
	props: [string, string][]
): string => {
	const lines = [
		...(title ? [`title: ${JSON.stringify(title)}`] : []),
		...props.map(([key, value]) => `${yamlKey(key)}: ${JSON.stringify(value)}`),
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

const tableCell = (value: string): string =>
	value.replace(LINE_BREAKS, " ").replace(PIPE, "\\|").trim();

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

const pageText = (item: Planned, isRow: boolean, layout: Layout): string => {
	const lines = clean(item.source.text ?? "").split("\n");
	dropBlankLines(lines);
	if (lines[0] && HEADING.test(lines[0])) {
		lines.shift();
		dropBlankLines(lines);
	}
	const props = isRow ? takeProperties(lines) : [];
	const rest = relink(callouts(lines.join("\n")), item, layout).trimEnd();
	return `${frontMatter(item.title, props)}${rest ? `${rest}\n` : ""}`;
};

/** Row pages by their database's key and title, for the table's links. */
const rowLinks = (
	planned: readonly Planned[],
	databaseKeys: ReadonlySet<string>
): Map<string, Map<string, string>> => {
	const byDatabase = new Map<string, Map<string, string>>();
	for (const item of planned) {
		if (
			databaseKeys.has(item.parentKey) &&
			item.path.toLowerCase().endsWith(NOTE_EXT)
		) {
			const rows = byDatabase.get(item.parentKey) ?? new Map<string, string>();
			const title =
				(item.source.text ? headingOf(item.source.text) : null) ??
				stemOfPath(item.path);
			if (!rows.has(nameKey(title))) {
				rows.set(nameKey(title), item.path);
			}
			byDatabase.set(item.parentKey, rows);
		}
	}
	return byDatabase;
};

/** The CSV as a Markdown table, each row's first cell linking to its page. */
const tableText = (
	item: Planned,
	links: ReadonlyMap<string, string>
): string => {
	const [header = [], ...rows] = parseCsv(item.source.text ?? "");
	const from = dirname(item.path);
	const body = rows.map((row) => {
		const cells = header.map((_, index) => tableCell(row[index] ?? ""));
		const page = links.get(nameKey((row[0] ?? "").trim()));
		if (page && cells[0]) {
			cells[0] = `[${cells[0]}](${encode(relative(from, page))})`;
		}
		return `| ${cells.join(" | ")} |`;
	});
	return [
		`| ${header.map(tableCell).join(" | ")} |`,
		`| ${header.map(() => "---").join(" | ")} |`,
		...body,
	].join("\n");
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

/**
 * The export as Ground files. Paths are relative to the export's root; the
 * caller places them in the workspace (planImport).
 */
export const fromNotion = (sources: readonly NotionSource[]): NotionImport => {
	const kept = dropCsvTwins(sources);
	const layout = planPaths(kept, titlesById(kept));
	const databaseKeys = new Set<string>();
	for (const item of layout.planned) {
		const name = nameOf(item.source.path);
		if (name?.ext === ".csv") {
			databaseKeys.add(`${item.oldDir}/${name.id}`);
		}
	}
	const rows = rowLinks(layout.planned, databaseKeys);

	// A page and its database share a path: the page's text comes first, then the table.
	const pages = new Map<string, string>();
	const tables = new Map<string, string>();
	const files: NotionFile[] = [];
	for (const item of layout.planned) {
		const name = nameOf(item.source.path);
		if (item.source.text === undefined || !name) {
			files.push({ from: item.source.path, path: item.path });
		} else if (name.ext === ".md") {
			const isRow = databaseKeys.has(item.parentKey);
			pages.set(item.path, pageText(item, isRow, layout));
		} else if (name.ext === ".csv") {
			const links = rows.get(`${item.oldDir}/${name.id}`) ?? new Map();
			tables.set(item.path, tableText(item, links));
		} else {
			files.push({ from: item.source.path, path: item.path });
		}
	}
	const texts = new Map(pages);
	for (const [path, table] of tables) {
		const page = pages.get(path)?.trimEnd();
		texts.set(path, page ? `${page}\n\n${table}\n` : `${table}\n`);
	}
	for (const [path, text] of texts) {
		files.push({ from: path, path, text });
	}
	files.sort((a, b) => byPath(a.path, b.path));
	return {
		databases: [...tables.keys()],
		files,
		pages: texts.size,
		top: topNames(files),
	};
};
