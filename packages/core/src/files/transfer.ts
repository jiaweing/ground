import { nameKey, uniqueStem } from "./names";
import {
	ATTACHMENTS_DIR,
	childrenDirOf,
	dirname,
	isIgnoredPath,
	isNotePath,
	isWithin,
	joinPath,
	NOTE_EXT,
	toPosix,
} from "./paths";

/**
 * Export and import of workspace files (docs/design/app-ui.md, Export): which
 * files an export takes, and where imported files land.
 */

export type ExportScope =
	| { kind: "workspace" }
	| { kind: "page"; path: string; subpages: boolean };

/** Files other tools leave in folders and zips; never workspace content. */
const JUNK_NAMES = new Set([
	"__macosx",
	".ds_store",
	"thumbs.db",
	"desktop.ini",
]);

const LEADING = /^(\.\/|\/)+/;

/** A path from a zip or a folder pick, cleaned: forward slashes, no leading `./` or `/`. */
export const cleanPath = (path: string): string =>
	toPosix(path).replace(LEADING, "");

/** True for metadata folders and files that an export or import skips. */
export const isJunkPath = (path: string): boolean =>
	isIgnoredPath(path) ||
	path.split("/").some((segment) => JUNK_NAMES.has(segment.toLowerCase()));

/** Every file an export takes, from all the file paths in the workspace. */
export const exportPaths = (
	files: readonly string[],
	scope: ExportScope,
	includeFiles: boolean,
	linked: ReadonlySet<string> = new Set()
): string[] => {
	const wanted = (path: string): boolean => {
		if (isJunkPath(path)) {
			return false;
		}
		if (scope.kind === "workspace") {
			return includeFiles || isNotePath(path);
		}
		if (path === scope.path) {
			return true;
		}
		if (includeFiles && linked.has(path)) {
			return true;
		}
		return (
			scope.subpages &&
			isWithin(path, childrenDirOf(scope.path)) &&
			(includeFiles || isNotePath(path))
		);
	};
	return files.filter(wanted).sort();
};

const LINK_TARGET = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const EMBED = /!\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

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

const decode = (value: string): string => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

/**
 * Workspace paths a page's links and embeds can point to, other than pages:
 * images and attached files. Each link gives every place it can resolve to
 * (beside the page, from the workspace root, the attachments folder), so the
 * caller keeps the ones that exist.
 */
export const linkedPaths = (pagePath: string, text: string): string[] => {
	const found = new Set<string>();
	const add = (path: string) => {
		if (path && !isNotePath(path)) {
			found.add(path);
		}
	};
	for (const match of text.matchAll(LINK_TARGET)) {
		const target = decode((match[1] ?? "").split("#")[0]?.split("?")[0] ?? "");
		if (!target || SCHEME.test(target)) {
			continue;
		}
		if (target.startsWith("/")) {
			add(normalize(target));
		} else {
			add(normalize(joinPath(dirname(pagePath), target)));
			add(normalize(target));
		}
	}
	for (const match of text.matchAll(EMBED)) {
		const name = (match[1] ?? "").trim();
		add(normalize(name));
		add(normalize(joinPath(ATTACHMENTS_DIR, name)));
	}
	return [...found];
};

const TITLE_HEADING = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
const LEADING_BOM = /^\uFEFF/;
const BLANK_LINES = /^(?:[ \t]*\r?\n)*/;
const TRAILING_CR = /\r$/;

/**
 * An imported page without a first `# Heading` that only repeats its title,
 * which the page already shows above its text. Front matter stays.
 */
export const withoutTitleHeading = (
	text: string,
	titles: readonly string[]
): string => {
	const body = text.replace(LEADING_BOM, "");
	const head = FRONT_MATTER.exec(body)?.[0] ?? "";
	const rest = body.slice(head.length);
	const lead = BLANK_LINES.exec(rest)?.[0] ?? "";
	const end = rest.indexOf("\n", lead.length);
	const line = rest
		.slice(lead.length, end === -1 ? undefined : end)
		.replace(TRAILING_CR, "");
	const heading = TITLE_HEADING.exec(line)?.[1];
	if (!heading) {
		return text;
	}
	const keys = new Set(titles.map((title) => nameKey(title.trim())));
	if (!keys.has(nameKey(heading.trim()))) {
		return text;
	}
	const after = end === -1 ? "" : rest.slice(end + 1).replace(BLANK_LINES, "");
	return `${head}${after}`;
};

export interface ImportPlan {
	/** Where each imported file goes in the workspace, by its path in the import. */
	targets: Map<string, string>;
}

const FILE_EXT = /(\.[^.\s/]{1,16})$/;

/** The taken names that end in `ext`, without it, so `uniqueStem` can check stems. */
const keysWithout = (taken: ReadonlySet<string>, ext: string): Set<string> => {
	const tail = nameKey(ext);
	const out = new Set<string>();
	for (const key of taken) {
		if (key.endsWith(tail)) {
			out.add(key.slice(0, -tail.length));
		}
	}
	return out;
};

/** The name a top-level entry claims in the workspace root: a page's stem, or a folder or file name. */
const topName = (first: string, nested: boolean): string =>
	!nested && first.toLowerCase().endsWith(NOTE_EXT)
		? first.slice(0, -NOTE_EXT.length)
		: first;

/**
 * Where imported files land: at the top of the workspace, keeping their
 * nesting. A page and its folder of subpages move together; a name already
 * taken at the top gets ` 1`, ` 2`... The attachments folder merges.
 * `existing` lists the names at the top of the workspace (`Plan.md`, `Notes`).
 */
/** A top-level name without its `.md`, as pages and their folders share it. */
const stemOfTop = (name: string): string =>
	name.toLowerCase().endsWith(NOTE_EXT)
		? name.slice(0, -NOTE_EXT.length)
		: name;

/**
 * `name`, or `name 1`, `name 2`... when taken. A loose file keeps its
 * extension: `photo.png` becomes `photo 1.png`.
 */
const freeName = (
	name: string,
	folderOrPage: boolean,
	taken: ReadonlySet<string>
): string => {
	const ext = folderOrPage ? "" : (FILE_EXT.exec(name)?.[1] ?? "");
	const stem = name.slice(0, name.length - ext.length);
	return `${uniqueStem(stem, ext ? keysWithout(taken, ext) : taken)}${ext}`;
};

export const planImport = (
	paths: readonly string[],
	existing: Iterable<string>
): ImportPlan => {
	const taken = new Set([...existing].map((name) => nameKey(stemOfTop(name))));
	const renamed = new Map<string, string>();
	const targets = new Map<string, string>();
	for (const raw of paths) {
		const path = cleanPath(raw);
		if (!path || isJunkPath(path)) {
			continue;
		}
		const [first = "", ...rest] = path.split("/");
		const nested = rest.length > 0;
		if (nested && nameKey(first) === nameKey(ATTACHMENTS_DIR)) {
			targets.set(raw, joinPath(ATTACHMENTS_DIR, rest.join("/")));
			continue;
		}
		const name = topName(first, nested);
		const key = nameKey(name);
		let next = renamed.get(key);
		if (next === undefined) {
			next = freeName(name, nested || name !== first, taken);
			taken.add(nameKey(next));
			renamed.set(key, next);
		}
		const head =
			nested || !first.toLowerCase().endsWith(NOTE_EXT)
				? next
				: `${next}${NOTE_EXT}`;
		targets.set(raw, nested ? `${head}/${rest.join("/")}` : head);
	}
	return { targets };
};
