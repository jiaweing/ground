import {
	mkdir,
	readdir,
	readFile,
	rename,
	stat,
	writeFile,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
	emptyNoteMeta,
	joinFrontMatter,
	parseFrontMatter,
} from "@ground/core/files/front-matter";
import { writeFrontMatter } from "@ground/core/files/front-matter-write";
import {
	compareTitles,
	fileStemForTitle,
	nameKey,
	titleFromFile,
	titleKeyFor,
	uniqueStem,
} from "@ground/core/files/names";
import { splitFrontMatter } from "@ground/core/files/note-text";
import {
	ATTACHMENTS_DIR,
	childrenDirOf,
	dirname,
	isIgnoredPath,
	isNotePath,
	joinPath,
	NOTE_EXT,
	stemOf,
	toPosix,
	trashPathOf,
	workspacePath,
} from "@ground/core/files/paths";
import { newId } from "@ground/core/model/ids";
import { UNTITLED } from "@ground/core/model/page";
import {
	plainLines,
	type SearchDoc,
	type SearchResult,
	searchDocs,
} from "@ground/core/text/search";

/** A page as agents see it: where it is and what it is called. */
export interface PageEntry {
	/** Titles of the pages above it, outermost first. */
	parents: readonly string[];
	path: string;
	title: string;
}

export interface PageContent extends PageEntry {
	/** The Markdown body, without front matter, with `\n` line endings. */
	body: string;
	/** Front matter properties that are not Ground's own keys. */
	props: Record<string, unknown>;
}

const CRLF = /\r\n/g;

export class PageError extends Error {}

/**
 * A Ground workspace on disk: a folder of Markdown files (docs/format.md).
 * Everything here reads and writes the files directly, so it works whether
 * or not the app is open, and the app picks the changes up from the folder.
 */
export class Folder {
	readonly root: string;

	constructor(root: string) {
		this.root = resolve(root);
	}

	/** The absolute path of a workspace path, refusing anything that leaves the folder. */
	private absolute(path: string, allowTrash = false): string {
		const clean = workspacePath(path);
		if (clean === null || isIgnoredPath(clean, allowTrash)) {
			throw new PageError(`Not a page path in this workspace: ${path}`);
		}
		const full = resolve(this.root, ...clean.split("/"));
		const inside = relative(this.root, full);
		if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
			throw new PageError(`Not a page path in this workspace: ${path}`);
		}
		return full;
	}

	private async exists(full: string): Promise<boolean> {
		try {
			await stat(full);
			return true;
		} catch {
			return false;
		}
	}

	private async readRaw(
		path: string
	): Promise<{ crlf: boolean; text: string }> {
		const full = this.absolute(path);
		let raw: string;
		try {
			raw = await readFile(full, "utf8");
		} catch (error) {
			throw new PageError(`No page at ${path}`, { cause: error });
		}
		return { crlf: raw.includes("\r\n"), text: raw.replace(CRLF, "\n") };
	}

	/** Writes through a temp file and a rename, so a reader never sees half a file. */
	private async writeRaw(
		path: string,
		text: string,
		crlf: boolean
	): Promise<void> {
		const full = this.absolute(path);
		await mkdir(resolve(full, ".."), { recursive: true });
		const temp = `${full}.${process.pid}.${Date.now()}.tmp`;
		await writeFile(temp, crlf ? text.replace(/\n/g, "\r\n") : text, "utf8");
		await rename(temp, full);
	}

	/** Every page in the workspace, in the sidebar's order (depth first, natural title order). */
	pages(): Promise<PageEntry[]> {
		return this.scan("", []);
	}

	private async scan(
		dir: string,
		parents: readonly string[]
	): Promise<PageEntry[]> {
		let entries: import("node:fs").Dirent[];
		try {
			entries = await readdir(
				dir === "" ? this.root : join(this.root, ...dir.split("/")),
				{ withFileTypes: true }
			);
		} catch {
			return [];
		}
		const notePaths: string[] = [];
		const dirs = new Map<string, string>();
		for (const entry of entries) {
			const path = joinPath(dir, entry.name);
			if (isIgnoredPath(path) || path === ATTACHMENTS_DIR) {
				continue;
			}
			if (entry.isDirectory()) {
				dirs.set(nameKey(entry.name), entry.name);
			} else if (entry.isFile() && isNotePath(entry.name)) {
				notePaths.push(path);
			}
		}
		const notes = await Promise.all(
			notePaths.map(
				async (path): Promise<PageEntry> => ({
					parents,
					path,
					title: await this.titleOf(path),
				})
			)
		);
		notes.sort((left, right) => compareTitles(left.title, right.title));
		const noteKeys = new Set(notes.map((note) => nameKey(stemOf(note.path))));
		const folders = [...dirs.entries()]
			.filter(([key]) => !noteKeys.has(key))
			.map(([, name]) => name)
			.sort(compareTitles);
		const underNotes = await Promise.all(
			notes.map(async (note) => {
				const childDir = dirs.get(nameKey(stemOf(note.path)));
				const children = childDir
					? await this.scan(joinPath(dir, childDir), [...parents, note.title])
					: [];
				return [note, ...children];
			})
		);
		const underFolders = await Promise.all(
			folders.map((folder) =>
				this.scan(joinPath(dir, folder), [...parents, folder])
			)
		);
		return [...underNotes.flat(), ...underFolders.flat()];
	}

	private async titleOf(path: string): Promise<string> {
		try {
			const { text } = await this.readRaw(path);
			return titleFromFile(
				stemOf(path),
				parseFrontMatter(splitFrontMatter(text).yaml).meta.title
			);
		} catch {
			return stemOf(path);
		}
	}

	/**
	 * A page by its path (`Projects/Launch plan.md`, with or without `.md`) or
	 * by its title when exactly one page has it.
	 */
	async find(ref: string): Promise<PageEntry> {
		const trimmed = toPosix(ref.trim());
		const pages = await this.pages();
		const asPath = isNotePath(trimmed) ? trimmed : `${trimmed}${NOTE_EXT}`;
		const byPath = pages.find((page) => nameKey(page.path) === nameKey(asPath));
		if (byPath) {
			return byPath;
		}
		const key = nameKey(trimmed);
		const byTitle = pages.filter((page) => nameKey(page.title) === key);
		if (byTitle.length === 1 && byTitle[0]) {
			return byTitle[0];
		}
		if (byTitle.length > 1) {
			throw new PageError(
				`${byTitle.length} pages are called "${ref}": ${byTitle.map((page) => page.path).join(", ")}. Use the path.`
			);
		}
		throw new PageError(`No page called "${ref}"`);
	}

	async read(ref: string): Promise<PageContent> {
		const page = await this.find(ref);
		const { text } = await this.readRaw(page.path);
		const { body, yaml } = splitFrontMatter(text);
		return { ...page, body, props: parseFrontMatter(yaml).props };
	}

	/** Replaces a page's body and keeps its front matter (icon, id, properties). */
	async write(ref: string, body: string): Promise<PageEntry> {
		const page = await this.find(ref);
		const { crlf, text } = await this.readRaw(page.path);
		const { yaml } = splitFrontMatter(text);
		await this.writeRaw(
			page.path,
			joinFrontMatter(yaml, withEndNewline(body)),
			crlf
		);
		return page;
	}

	async append(ref: string, markdown: string): Promise<PageEntry> {
		const page = await this.find(ref);
		const { crlf, text } = await this.readRaw(page.path);
		const { body, yaml } = splitFrontMatter(text);
		const base = body.trimEnd();
		const next = base === "" ? markdown : `${base}\n\n${markdown}`;
		await this.writeRaw(
			page.path,
			joinFrontMatter(yaml, withEndNewline(next)),
			crlf
		);
		return page;
	}

	/** Creates a page at the top or under `parent`, with a unique file name, and returns it. */
	async create(title: string, body = "", parent?: string): Promise<PageEntry> {
		const parentPage = parent ? await this.find(parent) : null;
		const dir = parentPage ? childrenDirOf(parentPage.path) : "";
		const clean = title.trim();
		const taken = new Set<string>();
		try {
			const entries = await readdir(
				dir === "" ? this.root : this.absolute(dir)
			);
			for (const name of entries) {
				taken.add(
					nameKey(isNotePath(name) ? name.slice(0, -NOTE_EXT.length) : name)
				);
			}
		} catch {
			// The parent has no children folder yet.
		}
		const stem = uniqueStem(clean ? fileStemForTitle(clean) : UNTITLED, taken);
		const meta = {
			...emptyNoteMeta(),
			created: new Date().toISOString(),
			id: newId(),
			title: titleKeyFor(clean, stem),
		};
		const path = joinPath(dir, `${stem}${NOTE_EXT}`);
		const yaml = writeFrontMatter(null, meta, {});
		await this.writeRaw(
			path,
			joinFrontMatter(yaml, withEndNewline(body)),
			false
		);
		return {
			parents: parentPage ? [...parentPage.parents, parentPage.title] : [],
			path,
			title: clean || stem,
		};
	}

	/**
	 * Moves a page, and its subpages, into the `.trash` folder at the same
	 * place in the tree. A page already in the trash under that name is kept:
	 * the new one gets ` 1`, ` 2`... like any name clash.
	 */
	async trash(ref: string): Promise<PageEntry> {
		const page = await this.find(ref);
		const childDir = childrenDirOf(page.path);
		const hasChildren = await this.exists(this.absolute(childDir));
		const trashDir = dirname(trashPathOf(page.path));
		const fullTrashDir = this.absolute(trashDir, true);
		await mkdir(fullTrashDir, { recursive: true });
		const taken = new Set(
			(await readdir(fullTrashDir)).map((name) =>
				nameKey(isNotePath(name) ? name.slice(0, -NOTE_EXT.length) : name)
			)
		);
		const stem = uniqueStem(stemOf(page.path), taken);
		await rename(
			this.absolute(page.path),
			this.absolute(joinPath(trashDir, `${stem}${NOTE_EXT}`), true)
		);
		if (hasChildren) {
			await rename(
				this.absolute(childDir),
				this.absolute(joinPath(trashDir, stem), true)
			);
		}
		return page;
	}

	/** Pages whose title holds every word of the query, then pages whose text holds it. */
	async search(query: string, limit = 20): Promise<SearchResult> {
		const pages = await this.pages();
		const docs: SearchDoc[] = await Promise.all(
			pages.map(async (page) => ({
				...page,
				lines: plainLines((await this.readRaw(page.path)).text),
			}))
		);
		return searchDocs(docs, query, limit);
	}
}

const withEndNewline = (text: string): string =>
	text === "" || text.endsWith("\n") ? text : `${text}\n`;
