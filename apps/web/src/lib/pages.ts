import {
	emptyNoteMeta,
	joinFrontMatter,
	type NoteMeta,
	type Props,
	parseFrontMatter,
} from "@ground/core/files/front-matter";
import { writeFrontMatter } from "@ground/core/files/front-matter-write";
import {
	compareTitles,
	fileStemForTitle,
	nameKey,
	titleFromFile,
	uniqueStem,
} from "@ground/core/files/names";
import { noteHeader } from "@ground/core/files/note-header";
import { splitFrontMatter } from "@ground/core/files/note-text";
import {
	BASE_EXT,
	childrenDirOf,
	dirname,
	joinPath,
	NOTE_EXT,
	OWN_BASE,
	stemOf,
	TRASH_DIR,
} from "@ground/core/files/paths";
import type { Block, PageValue } from "@ground/core/model/content";
import { newId } from "@ground/core/model/ids";
import { UNTITLED } from "@ground/core/model/page";
import {
	metaWithTitle,
	type PageFile,
	readPageFile,
	writePageFile,
} from "@ground/markdown/page-file";
import { entriesOf } from "@/lib/scan";
import {
	dirAt,
	fileAt,
	type Parent,
	pageDirOf,
	readText,
	segmentsOf,
	type Workspace,
	writeText,
} from "@/lib/workspace";

/**
 * Changing the pages of a workspace: making, renaming, moving, copying and
 * trashing them, and the rows of a database. It reads and writes Markdown,
 * which the first screen does without (docs/plan.md, Performance), so the app
 * frame fetches this file when it needs it.
 */

/** Note stems already used in a directory, by `nameKey`. */
const takenStems = async (
	dir: FileSystemDirectoryHandle,
	except?: string
): Promise<Set<string>> => {
	const taken = new Set<string>();
	for await (const [name, handle] of entriesOf(dir)) {
		const stem =
			handle.kind === "file" && name.toLowerCase().endsWith(NOTE_EXT)
				? name.slice(0, -NOTE_EXT.length)
				: name;
		if (stem !== except) {
			taken.add(nameKey(stem));
		}
	}
	return taken;
};

const SUBPAGE = "page";

const subpageBlock = (title: string): Block => ({
	children: [{ text: "" }],
	type: SUBPAGE,
	value: title,
});

const isSubpage = (node: unknown): boolean =>
	typeof node === "object" &&
	node !== null &&
	(node as Block).type === SUBPAGE &&
	typeof (node as Block).value === "string";

/** Titles of the subpage blocks anywhere in a body. */
const linkedTitles = (
	blocks: readonly unknown[],
	found = new Set<string>()
): Set<string> => {
	for (const block of blocks) {
		if (isSubpage(block)) {
			found.add((block as Block).value as string);
		} else if (Array.isArray((block as Block | null)?.children)) {
			linkedTitles((block as Block).children, found);
		}
	}
	return found;
};

const isBlankBody = (value: PageValue): boolean =>
	value.length === 0 ||
	(value.length === 1 &&
		value[0]?.type === "p" &&
		value[0].children.every(
			(child) => "text" in child && (child as { text: string }).text === ""
		));

/** The body with a subpage block for each child page it does not show yet. */
const withSubpages = (
	value: PageValue,
	titles: readonly string[]
): PageValue => {
	const linked = linkedTitles(value);
	const missing = titles.filter((title) => !linked.has(title));
	if (missing.length === 0) {
		return value;
	}
	const blocks = missing.map(subpageBlock);
	return isBlankBody(value) ? blocks : [...value, ...blocks];
};

/** Maps the subpage blocks anywhere in a body; null drops the block. */
const mapSubpages = (
	value: readonly Block[],
	map: (title: string) => string | null
): Block[] =>
	value.flatMap((block): Block[] => {
		// A text leaf inside an inline element (a link) has no children.
		if (!Array.isArray(block.children)) {
			return [block];
		}
		if (isSubpage(block)) {
			const next = map(block.value as string);
			if (next === null) {
				return [];
			}
			if (next === block.value) {
				return [block];
			}
			const { url: _url, ...rest } = block;
			return [{ ...rest, value: next }];
		}
		if (block.children.some((child) => "children" in child)) {
			return [
				{ ...block, children: mapSubpages(block.children as Block[], map) },
			];
		}
		return [block];
	});

const noteOfDir = (dirPath: string): string | null =>
	dirPath === "" ? null : `${dirPath}${NOTE_EXT}`;

/**
 * Edits the subpage blocks in the page that holds `childPath`, when that
 * parent is a page and not a database. `edit` gets the parent's body with
 * its subpage blocks read, and returns the new body or null to leave it.
 */
const editParent = async (
	workspace: Workspace,
	childPath: string,
	titles: readonly string[],
	edit: (value: PageValue) => PageValue | null
): Promise<void> => {
	const parentPath = noteOfDir(dirname(childPath));
	if (!parentPath) {
		return;
	}
	const text = await readText(workspace.root, parentPath).catch(() => null);
	if (text === null) {
		return;
	}
	const known = new Set(titles);
	const file = readPageFile(text, {
		isChildPage: (title) => known.has(title),
		stem: stemOf(parentPath),
	});
	if (file.frontMatter.meta.database !== null) {
		return;
	}
	const value = edit(file.value);
	if (!value) {
		return;
	}
	await writeText(
		workspace.root,
		parentPath,
		writePageFile(
			{
				meta: file.frontMatter.meta,
				props: file.frontMatter.props,
				value,
			},
			{ previous: file }
		)
	);
};

/** Shows a new subpage in its parent page's body, at the end. */
const linkInParent = (
	workspace: Workspace,
	childPath: string,
	title: string
): Promise<void> =>
	editParent(workspace, childPath, [title], (value) =>
		linkedTitles(value).has(title) ? null : withSubpages(value, [title])
	);

/** Renames a subpage block in the parent, or removes it when `to` is null. */
const relinkInParent = (
	workspace: Workspace,
	childPath: string,
	from: string,
	to: string | null
): Promise<void> =>
	editParent(workspace, childPath, [from], (value) =>
		linkedTitles(value).has(from)
			? mapSubpages(value, (title) => (title === from ? to : title))
			: null
	);

const titleAt = async (
	workspace: Workspace,
	path: string
): Promise<string | null> => {
	const handle = await fileAt(workspace.root, path).catch(() => null);
	if (!handle) {
		return null;
	}
	const { title } = noteHeader(await (await handle.getFile()).text());
	return titleFromFile(stemOf(path), title);
};

/**
 * Creates an empty page under `parent` (or at the top), named `title` if
 * given, and returns its path and title. A subpage shows in its parent's
 * body unless `link` is false (the editor places the block itself).
 */
export const createPage = async (
	workspace: Workspace,
	parent: Parent | null,
	title?: string,
	link = true
): Promise<{ path: string; title: string }> => {
	const dirPath = pageDirOf(parent);
	const dir = await dirAt(workspace.root, dirPath, true);
	const clean = title?.trim() ?? "";
	const stem = uniqueStem(
		clean ? fileStemForTitle(clean) : UNTITLED,
		await takenStems(dir)
	);
	const created = {
		...emptyNoteMeta(),
		created: new Date().toISOString(),
		id: newId(),
	};
	const meta = clean ? metaWithTitle(created, clean, stem) : created;
	const path = joinPath(dirPath, `${stem}${NOTE_EXT}`);
	await writeText(
		workspace.root,
		path,
		writePageFile({
			meta,
			props: {},
			value: [{ children: [{ text: "" }], type: "p" }],
		})
	);
	const named = titleFromFile(stem, meta.title);
	if (link && parent?.kind === "page") {
		await linkInParent(workspace, path, named);
	}
	return { path, title: named };
};

export interface OpenedPage {
	file: PageFile;
	path: string;
	text: string;
	title: string;
}

/**
 * A page from its file's text; `childTitles` turns links to its subpages into
 * subpage blocks, and a subpage the body does not link yet shows at its end
 * (not for a database, whose children are rows).
 */
export const parsePage = (
	text: string,
	path: string,
	childTitles: readonly string[]
): OpenedPage => {
	const children = new Set(childTitles);
	const read = readPageFile(text, {
		isChildPage: (title) => children.has(title),
		stem: stemOf(path),
	});
	const file =
		read.frontMatter.meta.database === null
			? { ...read, value: withSubpages(read.value, childTitles) }
			: read;
	return { file, path, text, title: file.title ?? stemOf(path) };
};

export const openPage = async (
	workspace: Workspace,
	path: string,
	childTitles: readonly string[]
): Promise<OpenedPage> =>
	parsePage(await readText(workspace.root, path), path, childTitles);

/** Where the page with this id is now, of the places given; null when it is in none. */
export const pageWithId = async (
	workspace: Workspace,
	paths: readonly string[],
	id: string
): Promise<string | null> => {
	const ids = await Promise.all(
		paths.map(async (path) => {
			const text = await readText(workspace.root, path).catch(() => "");
			const { yaml } = splitFrontMatter(text.replaceAll("\r\n", "\n"));
			return parseFrontMatter(yaml).meta.id;
		})
	);
	return paths[ids.indexOf(id)] ?? null;
};

/** The file text for a page body, keeping its front matter and line endings. */
export const pageText = (page: OpenedPage, value: PageFile["value"]): string =>
	writePageFile(
		{
			meta: page.file.frontMatter.meta,
			props: page.file.frontMatter.props,
			value,
		},
		{ previous: page.file }
	);

/**
 * The page with new front matter (icon, cover) and its body, not yet written.
 * The file is read back from the new text, so the next body save compares
 * against the new front matter and keeps it.
 */
export const pageWithMeta = (
	page: OpenedPage,
	value: PageFile["value"],
	meta: NoteMeta
): OpenedPage => {
	const text = writePageFile(
		{ meta, props: page.file.frontMatter.props, value },
		{ previous: page.file }
	);
	const read = readPageFile(text, { stem: stemOf(page.path) });
	return { ...page, file: { ...read, value }, text };
};

const copyDir = async (
	from: FileSystemDirectoryHandle,
	to: FileSystemDirectoryHandle
): Promise<void> => {
	for await (const [name, handle] of entriesOf(from)) {
		if (handle.kind === "directory") {
			await copyDir(
				handle as FileSystemDirectoryHandle,
				await to.getDirectoryHandle(name, { create: true })
			);
		} else {
			const file = await (handle as FileSystemFileHandle).getFile();
			const target = await to.getFileHandle(name, { create: true });
			const writable = await target.createWritable();
			await writable.write(file);
			await writable.close();
		}
	}
};

/**
 * Takes the `.base` file Ground wrote for a database along when its note
 * moves. One the user made stays where it is.
 */
const moveOwnBase = async (
	from: FileSystemDirectoryHandle,
	stem: string,
	to: FileSystemDirectoryHandle,
	name: string
): Promise<void> => {
	const base = await from.getFileHandle(`${stem}${BASE_EXT}`).catch(() => null);
	const text = base ? await (await base.getFile()).text() : "";
	if (!text.startsWith(OWN_BASE)) {
		return;
	}
	await from.removeEntry(`${stem}${BASE_EXT}`);
	const target = `${name}${BASE_EXT}`;
	const taken = await to.getFileHandle(target).catch(() => null);
	if (!taken) {
		await writeText(to, target, text);
	}
};

/**
 * Renames a page: the file, its `title:` when the name cannot hold the title,
 * and its folder of subpages. Returns the new path.
 */
export const renamePage = async (
	workspace: Workspace,
	page: OpenedPage,
	value: PageFile["value"],
	title: string
): Promise<OpenedPage> => {
	const clean = title.trim() || UNTITLED;
	const oldStem = stemOf(page.path);
	const dirPath = dirname(page.path);
	const dir = await dirAt(workspace.root, dirPath);
	const wanted = fileStemForTitle(clean);
	const stem =
		nameKey(wanted) === nameKey(oldStem)
			? wanted
			: uniqueStem(wanted, await takenStems(dir, oldStem));
	const meta = metaWithTitle(page.file.frontMatter.meta, clean, stem);
	const text = writePageFile(
		{ meta, props: page.file.frontMatter.props, value },
		{ previous: page.file }
	);
	const path = joinPath(dirPath, `${stem}${NOTE_EXT}`);
	if (stem === oldStem) {
		await writeText(workspace.root, path, text);
	} else {
		const children = await dir.getDirectoryHandle(oldStem).catch(() => null);
		const temp = `.${oldStem}.renaming-${newId()}${NOTE_EXT}`;
		// Write the new file before removing the old one, so a failure loses nothing.
		await writeText(workspace.root, joinPath(dirPath, temp), text);
		await dir.removeEntry(`${oldStem}${NOTE_EXT}`);
		await writeText(workspace.root, path, text);
		await dir.removeEntry(temp);
		await moveOwnBase(dir, oldStem, dir, stem).catch(() => undefined);
		// A change of case only keeps the folder: it is the same folder on Windows and macOS.
		if (children && nameKey(stem) !== nameKey(oldStem)) {
			await copyDir(
				children,
				await dir.getDirectoryHandle(stem, { create: true })
			);
			await dir.removeEntry(oldStem, { recursive: true });
		}
	}
	const file = readPageFile(text, { stem });
	const renamed = file.title ?? stem;
	if (renamed !== page.title) {
		await relinkInParent(workspace, path, page.title, renamed);
	}
	return { file, path, text, title: renamed };
};

const copyFile = async (
	from: FileSystemFileHandle,
	dir: FileSystemDirectoryHandle,
	name: string
): Promise<void> => {
	const target = await dir.getFileHandle(name, { create: true });
	const writable = await target.createWritable();
	await writable.write(await from.getFile());
	await writable.close();
};

/**
 * Moves the note `<stem>.md` and its folder of subpages from `from` to `to`
 * as `<name>`. Copies first and removes after, so a failure loses nothing.
 */
const moveNote = async (
	from: FileSystemDirectoryHandle,
	stem: string,
	to: FileSystemDirectoryHandle,
	name: string
): Promise<void> => {
	const note = await from.getFileHandle(`${stem}${NOTE_EXT}`);
	const children = await from.getDirectoryHandle(stem).catch(() => null);
	await copyFile(note, to, `${name}${NOTE_EXT}`);
	if (children) {
		await copyDir(
			children,
			await to.getDirectoryHandle(name, { create: true })
		);
	}
	await from.removeEntry(`${stem}${NOTE_EXT}`);
	if (children) {
		await from.removeEntry(stem, { recursive: true });
	}
	await moveOwnBase(from, stem, to, name).catch(() => undefined);
};

const isEmptyDir = async (dir: FileSystemDirectoryHandle): Promise<boolean> => {
	for await (const _entry of entriesOf(dir)) {
		return false;
	}
	return true;
};

/** Removes the empty folders `.trash/<dirPath>` leaves behind, deepest first. */
const pruneTrash = async (
	root: FileSystemDirectoryHandle,
	dirPath: string
): Promise<void> => {
	const segments = segmentsOf(joinPath(TRASH_DIR, dirPath));
	while (segments.length > 0) {
		const name = segments.pop() ?? "";
		// biome-ignore lint/performance/noAwaitInLoops: each folder is the parent of the one before
		const parent = await dirAt(root, segments.join("/")).catch(() => null);
		const dir = await parent?.getDirectoryHandle(name).catch(() => null);
		if (!(parent && dir && (await isEmptyDir(dir)))) {
			return;
		}
		await parent.removeEntry(name);
	}
};

/**
 * Moves a page and its subpages to `.trash/` under the same path
 * (docs/format.md, Trash). Returns its path inside the trash.
 */
export const trashPage = async (
	workspace: Workspace,
	path: string
): Promise<string> => {
	const dirPath = dirname(path);
	const stem = stemOf(path);
	const from = await dirAt(workspace.root, dirPath);
	const to = await dirAt(workspace.root, joinPath(TRASH_DIR, dirPath), true);
	const name = uniqueStem(stem, await takenStems(to));
	const title = await titleAt(workspace, path);
	await moveNote(from, stem, to, name);
	if (title) {
		await relinkInParent(workspace, path, title, null);
	}
	return joinPath(dirPath, `${name}${NOTE_EXT}`);
};

/**
 * Moves a trashed page back to where it was, or to the top when its old
 * parent is gone. Returns its path in the workspace.
 */
export const restorePage = async (
	workspace: Workspace,
	trashPath: string
): Promise<string> => {
	const dirPath = dirname(trashPath);
	const stem = stemOf(trashPath);
	const from = await dirAt(workspace.root, joinPath(TRASH_DIR, dirPath));
	const parentLives =
		dirPath !== "" &&
		(await fileAt(workspace.root, `${dirPath}${NOTE_EXT}`).then(
			() => true,
			() => false
		));
	const home = dirPath
		? await dirAt(workspace.root, dirPath, parentLives).catch(() => null)
		: workspace.root;
	const to = home ?? workspace.root;
	const toPath = home ? dirPath : "";
	const name = uniqueStem(stem, await takenStems(to));
	await moveNote(from, stem, to, name);
	await pruneTrash(workspace.root, dirPath);
	const path = joinPath(toPath, `${name}${NOTE_EXT}`);
	const title = await titleAt(workspace, path);
	if (title) {
		await linkInParent(workspace, path, title);
	}
	return path;
};

/** Puts trashed pages back, one at a time, and gives where the first went. */
export const restoreAll = async (
	workspace: Workspace,
	trashed: string[]
): Promise<string> => {
	const restored: string[] = [];
	for (const path of trashed) {
		// biome-ignore lint/performance/noAwaitInLoops: one at a time, so two pages never take the same name
		restored.push(await restorePage(workspace, path));
	}
	return restored[0] ?? "";
};

/** Removes a trashed page and its subpages for good. */
export const deleteForever = async (
	workspace: Workspace,
	trashPath: string
): Promise<void> => {
	const dirPath = dirname(trashPath);
	const stem = stemOf(trashPath);
	const dir = await dirAt(workspace.root, joinPath(TRASH_DIR, dirPath));
	await dir.removeEntry(`${stem}${NOTE_EXT}`);
	await dir.removeEntry(stem, { recursive: true }).catch(() => undefined);
	await dir.removeEntry(`${stem}${BASE_EXT}`).catch(() => undefined);
	await pruneTrash(workspace.root, dirPath);
};

/** One row of a database: a child note and its values by property name. */
export interface DatabaseRow {
	cover: NoteMeta["cover"];
	icon: NoteMeta["icon"];
	/** The start of its text, as written: what a gallery card without a cover shows. */
	intro: string;
	path: string;
	title: string;
	values: Props;
}

/** How much of a row's text is kept for its card. */
const INTRO = 600;

const CRLF = /\r\n/g;
const LF = /\n/g;
const BOM = "\uFEFF";

/**
 * A note's text with its front matter changed by `edit`. Only the front
 * matter changes: the body, the line endings and a byte order mark stay as
 * they were written.
 */
const withFrontMatter = (
	read: string,
	edit: (meta: NoteMeta, props: Props) => { meta: NoteMeta; props: Props }
): string => {
	const bom = read.startsWith(BOM) ? BOM : "";
	const raw = read.slice(bom.length);
	const crlf = raw.includes("\r\n");
	const { body, yaml } = splitFrontMatter(raw.replace(CRLF, "\n"));
	const previous = parseFrontMatter(yaml);
	const next = edit(previous.meta, previous.props);
	const text = joinFrontMatter(
		writeFrontMatter(previous, next.meta, next.props),
		body
	);
	return bom + (crlf ? text.replace(LF, "\r\n") : text);
};

/**
 * Changes a note's front matter keys (not its properties) on disk, for a note
 * that is no longer the open page, such as a database left before its view
 * edits were written. The body stays as it was written.
 */
export const setNoteMeta = async (
	workspace: Workspace,
	path: string,
	edit: (meta: NoteMeta) => NoteMeta
): Promise<void> => {
	const read = await readText(workspace.root, path);
	const text = withFrontMatter(read, (meta, props) => ({
		meta: edit(meta),
		props,
	}));
	await writeText(workspace.root, path, text);
};

/** A database's rows: the notes in its folder, in title order. */
export const readRows = async (
	workspace: Workspace,
	databasePath: string
): Promise<DatabaseRow[]> => {
	const dirPath = childrenDirOf(databasePath);
	const dir = await dirAt(workspace.root, dirPath).catch(() => null);
	if (!dir) {
		return [];
	}
	const notes: [string, FileSystemFileHandle][] = [];
	for await (const [name, handle] of entriesOf(dir)) {
		if (handle.kind === "file" && name.toLowerCase().endsWith(NOTE_EXT)) {
			notes.push([name, handle as FileSystemFileHandle]);
		}
	}
	const rows = await Promise.all(
		notes.map(async ([name, handle]): Promise<DatabaseRow> => {
			const text = (await (await handle.getFile()).text()).replace(BOM, "");
			const stem = name.slice(0, -NOTE_EXT.length);
			const { body, yaml } = splitFrontMatter(text.replace(CRLF, "\n"));
			const { meta, props } = parseFrontMatter(yaml);
			return {
				cover: meta.cover,
				icon: meta.icon,
				intro: body.slice(0, INTRO),
				path: joinPath(dirPath, name),
				title: titleFromFile(stem, meta.title),
				values: props,
			};
		})
	);
	return rows.sort((left, right) => compareTitles(left.title, right.title));
};

/**
 * Sets values in a row's front matter; null removes the key. Only the front
 * matter changes, so the row's body stays as it was written.
 */
export const setRowValues = async (
	workspace: Workspace,
	rowPath: string,
	changes: Props
): Promise<void> => {
	const read = await readText(workspace.root, rowPath);
	const text = withFrontMatter(read, (meta, previous) => {
		const props: Props = { ...previous };
		for (const [name, value] of Object.entries(changes)) {
			const empty =
				value === null ||
				value === "" ||
				(Array.isArray(value) && value.length === 0);
			if (empty) {
				delete props[name];
			} else {
				props[name] = value;
			}
		}
		return { meta, props };
	});
	await writeText(workspace.root, rowPath, text);
};

/** Renames a row note (and its own subpages folder); returns its new path. */
export const renameRow = async (
	workspace: Workspace,
	rowPath: string,
	title: string
): Promise<string> => {
	const page = await openPage(workspace, rowPath, []);
	const renamed = await renamePage(workspace, page, page.file.value, title);
	return renamed.path;
};

/** The text of a copied note: a new `id` when it had one, so the copy is a page of its own. */
const freshCopy = (text: string): string =>
	withFrontMatter(text, (meta, props) => ({
		meta: meta.id === null ? meta : { ...meta, id: newId() },
		props,
	}));

/** Copies a folder of notes, each note with a new `id`; other files as they are. */
const copyDirFresh = async (
	from: FileSystemDirectoryHandle,
	to: FileSystemDirectoryHandle
): Promise<void> => {
	const entries: [string, FileSystemHandle][] = [];
	for await (const entry of entriesOf(from)) {
		entries.push(entry);
	}
	await Promise.all(
		entries.map(async ([name, handle]) => {
			if (handle.kind === "directory") {
				return copyDirFresh(
					handle as FileSystemDirectoryHandle,
					await to.getDirectoryHandle(name, { create: true })
				);
			}
			if (name.toLowerCase().endsWith(NOTE_EXT)) {
				const file = await (handle as FileSystemFileHandle).getFile();
				return writeText(to, name, freshCopy(await file.text()));
			}
			return copyFile(handle as FileSystemFileHandle, to, name);
		})
	);
};

/**
 * Copies a page and its subpages beside it, as "Plan 1" for "Plan". The copy
 * and each subpage get a new `id`; the parent page shows the copy in its
 * body. Returns the copy's path.
 */
export const duplicatePage = async (
	workspace: Workspace,
	path: string
): Promise<string> => {
	const dirPath = dirname(path);
	const stem = stemOf(path);
	const dir = await dirAt(workspace.root, dirPath);
	const name = uniqueStem(stem, await takenStems(dir));
	const read = await readText(workspace.root, path);
	const title = titleFromFile(
		stem,
		parseFrontMatter(splitFrontMatter(read).yaml).meta.title
	);
	const copyTitle = `${title}${name.slice(stem.length)}`;
	const text = withFrontMatter(read, (meta, props) => ({
		meta: {
			...metaWithTitle(meta, copyTitle, name),
			created: new Date().toISOString(),
			id: newId(),
		},
		props,
	}));
	const copyPath = joinPath(dirPath, `${name}${NOTE_EXT}`);
	await writeText(workspace.root, copyPath, text);
	const children = await dir.getDirectoryHandle(stem).catch(() => null);
	if (children) {
		await copyDirFresh(
			children,
			await dir.getDirectoryHandle(name, { create: true })
		);
	}
	const named = await titleAt(workspace, copyPath);
	if (named) {
		await linkInParent(workspace, copyPath, named);
	}
	return copyPath;
};

/**
 * Moves a page and its subpages under `parent` (a page, a folder, or the top
 * when null). The old parent page drops its subpage block and the new one
 * shows it. A name already in use there gets a number. Returns the new path.
 */
export const movePage = async (
	workspace: Workspace,
	path: string,
	parent: Parent | null
): Promise<string> => {
	const fromPath = dirname(path);
	const toPath = pageDirOf(parent);
	if (nameKey(fromPath) === nameKey(toPath)) {
		return path;
	}
	const own = nameKey(childrenDirOf(path));
	const target = nameKey(toPath);
	if (target === own || target.startsWith(`${own}/`)) {
		throw new Error("A page cannot go inside itself.");
	}
	const stem = stemOf(path);
	const from = await dirAt(workspace.root, fromPath);
	const to = await dirAt(workspace.root, toPath, true);
	const name = uniqueStem(stem, await takenStems(to));
	const title = await titleAt(workspace, path);
	await moveNote(from, stem, to, name);
	const moved = joinPath(toPath, `${name}${NOTE_EXT}`);
	if (title) {
		await relinkInParent(workspace, path, title, null);
	}
	const named = await titleAt(workspace, moved);
	if (named) {
		await linkInParent(workspace, moved, named);
	}
	// The last subpage out leaves no empty folder behind.
	if (fromPath !== "" && (await isEmptyDir(from))) {
		const above = await dirAt(workspace.root, dirname(fromPath));
		await above.removeEntry(from.name).catch(() => undefined);
	}
	return moved;
};

/** Sets a page's `order` key; null removes it, so the page sorts by title. */
export const setPageOrder = async (
	workspace: Workspace,
	path: string,
	order: string | null
): Promise<void> => {
	const read = await readText(workspace.root, path);
	const text = withFrontMatter(read, (meta, props) => ({
		meta: { ...meta, order },
		props,
	}));
	if (text !== read) {
		await writeText(workspace.root, path, text);
	}
};
