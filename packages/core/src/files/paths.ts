/**
 * Workspace-relative paths, per docs/format.md "Folder layout". Paths always
 * use `/` and never start with `/`; `Projects.md` is a page and its children
 * live in `Projects/`.
 */

export const NOTE_EXT = ".md";
export const BASE_EXT = ".base";
export const TRASH_DIR = ".trash";
export const CACHE_DIR = ".ground";
export const ATTACHMENTS_DIR = "attachments";

const IGNORED_SEGMENTS = new Set([
	".obsidian",
	".git",
	CACHE_DIR,
	"node_modules",
]);
/** A colon: a drive letter (`C:`), a URL scheme (`https:`, `javascript:`) or an NTFS stream. */
const COLON = /:/;
/** Windows drops a trailing dot or space, so `.. ` and `...` would act as `..`. */
const UNSAFE_SEGMENT = /[. ]$/;
const BACKSLASH = /\\/g;
const REPEATED_SLASH = /\/{2,}/g;

/** Workspace-relative paths always use `/`. */
export const toPosix = (path: string): string => path.replace(BACKSLASH, "/");

export const joinPath = (dir: string, name: string): string =>
	dir === "" ? name : `${dir}/${name}`;

export const dirname = (path: string): string => {
	const index = path.lastIndexOf("/");
	return index === -1 ? "" : path.slice(0, index);
};

export const basename = (path: string): string =>
	path.slice(path.lastIndexOf("/") + 1);

export const isNotePath = (path: string): boolean =>
	path.toLowerCase().endsWith(NOTE_EXT);

export const isBasePath = (path: string): boolean =>
	path.toLowerCase().endsWith(BASE_EXT);

/** Any file that is not a note or a `.base` view: images, PDFs and the like. */
export const isAttachmentPath = (path: string): boolean =>
	!(isNotePath(path) || isBasePath(path));

/** `Projects/Launch plan.md` to `Launch plan`. */
export const stemOf = (path: string): string => {
	const name = basename(path);
	return isNotePath(name) ? name.slice(0, -NOTE_EXT.length) : name;
};

/** The note file in `dir` for a stem: `Projects` and `Launch plan` give `Projects/Launch plan.md`. */
export const notePathIn = (dir: string, stem: string): string =>
	joinPath(dir, `${stem}${NOTE_EXT}`);

/** The folder holding a note's children: `Projects.md` to `Projects`. */
export const childrenDirOf = (notePath: string): string =>
	isNotePath(notePath) ? notePath.slice(0, -NOTE_EXT.length) : notePath;

/** A child page of a note (or of the workspace root when `parentPath` is null). */
export const childNotePath = (
	parentPath: string | null,
	stem: string
): string =>
	notePathIn(parentPath === null ? "" : childrenDirOf(parentPath), stem);

/** The note path of a page from its ancestors' stems and its own: `["Projects", "Launch plan"]`. */
export const notePathOf = (stems: readonly string[]): string =>
	notePathIn(stems.slice(0, -1).join("/"), stems.at(-1) ?? "");

/**
 * The note whose children folder holds `path`. So `Projects/Launch plan.md`
 * gives `Projects.md`. Null at the top level. The note may not exist, in
 * which case the folder is a folder node.
 */
export const parentNotePathOf = (path: string): string | null => {
	const dir = dirname(path);
	return dir === "" ? null : `${dir}${NOTE_EXT}`;
};

/** `Reading list.md` to `Reading list.base`, the Obsidian Bases view of a database. */
export const baseFilePathOf = (notePath: string): string =>
	`${childrenDirOf(notePath)}${BASE_EXT}`;

/**
 * How a `.base` file that Ground writes begins. Obsidian drops comments when
 * it saves a base, so one changed there is no longer Ground's to rewrite.
 */
export const OWN_BASE = "# Written by Ground";

/** Where an attachment added in Ground goes. */
export const attachmentPath = (name: string): string =>
	joinPath(ATTACHMENTS_DIR, name);

export const isInTrash = (path: string): boolean =>
	path === TRASH_DIR || path.startsWith(`${TRASH_DIR}/`);

export const trashPathOf = (path: string): string => joinPath(TRASH_DIR, path);

export const untrashPath = (path: string): string =>
	isInTrash(path) ? path.slice(TRASH_DIR.length + 1) : path;

/**
 * Paths Ground never treats as workspace content: `.obsidian`, `.git`,
 * `.ground`, `node_modules` and any other dot segment, except `.trash`
 * when `allowTrash` is set.
 */
export const isIgnoredPath = (path: string, allowTrash = false): boolean => {
	for (const segment of path.split("/")) {
		if (IGNORED_SEGMENTS.has(segment)) {
			return true;
		}
		if (segment.startsWith(".")) {
			if (allowTrash && segment === TRASH_DIR) {
				continue;
			}
			return true;
		}
	}
	return false;
};

/** True when `path` is `dir` or inside it. */
export const isWithin = (path: string, dir: string): boolean =>
	dir === "" || path === dir || path.startsWith(`${dir}/`);

/** Replace the `from` prefix of `path` with `to`. */
export const rebase = (path: string, from: string, to: string): string =>
	path === from ? to : joinPath(to, path.slice(from.length + 1));

/**
 * A link written in a file in `dir`, as a workspace path: `Ideas/Plan.md` and
 * `../Inbox.md` give `Inbox.md`. A link that climbs above the workspace
 * stops at its top, as a browser does.
 */
export const resolvePath = (dir: string, link: string): string => {
	const parts: string[] = [];
	const full = link.startsWith("/") ? link.slice(1) : joinPath(dir, link);
	for (const segment of full.split("/")) {
		if (segment === "..") {
			parts.pop();
		} else if (segment !== "" && segment !== ".") {
			parts.push(segment);
		}
	}
	return parts.join("/");
};

/**
 * How a file in `dir` links to `path`, both workspace paths: from `Ideas`,
 * `Ideas/Plan.md` is `Plan.md` and `Inbox.md` is `../Inbox.md`.
 */
export const relativePath = (dir: string, path: string): string => {
	const from = dir === "" ? [] : dir.split("/");
	const to = path.split("/");
	let shared = 0;
	while (
		shared < from.length &&
		shared < to.length - 1 &&
		from[shared] === to[shared]
	) {
		shared += 1;
	}
	return [...from.slice(shared).map(() => ".."), ...to.slice(shared)].join("/");
};

/**
 * A path from a file (front matter, a link) as a workspace-relative path:
 * `\` becomes `/`, `./` and repeated slashes go. Null when it would leave
 * the workspace (`..`, an absolute path, a drive letter), is a URL
 * (`https://h/a.png`, `javascript:x`), has a segment ending in a dot or a
 * space (`...`, `.. `), or names nothing.
 */
export const workspacePath = (path: string): string | null => {
	const posix = toPosix(path.trim()).replace(REPEATED_SLASH, "/");
	if (posix.startsWith("/") || COLON.test(posix)) {
		return null;
	}
	const segments = posix
		.split("/")
		.filter((part) => part !== "" && part !== ".");
	if (
		segments.length === 0 ||
		segments.some((part) => UNSAFE_SEGMENT.test(part))
	) {
		return null;
	}
	return segments.join("/");
};
