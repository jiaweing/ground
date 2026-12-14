import { fromNotion, isNotionExport } from "@ground/core/files/notion";
import {
	childrenDirOf,
	isNotePath,
	isWithin,
	stemOf,
} from "@ground/core/files/paths";
import {
	cleanPath,
	type ExportScope,
	exportPaths,
	isJunkPath,
	linkedPaths,
	planImport,
	withoutTitleHeading,
} from "@ground/core/files/transfer";
import { strToU8, unzipSync, zipSync } from "fflate";
import {
	listFiles,
	readFile,
	topNames,
	type Workspace,
	writeText,
} from "@/lib/workspace";

/**
 * Export and import (docs/design/app-ui.md, Export): a copy of pages to keep
 * on this computer as Markdown or a zip, and Markdown files, folders or zips
 * brought into the workspace.
 */

export interface Exported {
	blob: Blob;
	/** The download's file name. */
	name: string;
	pages: number;
}

/** Image and media types that do not get smaller in a zip. */
const STORED = /\.(png|jpe?g|gif|webp|avif|mp4|mov|webm|mp3|m4a|zip|gz|pdf)$/i;

const fileNameFor = (base: string): string =>
	(base.trim() || "Ground").replace(/[\\/:*?"<>|]/g, " ");

/** The files an export takes, read and packed: one page alone downloads as its `.md`, more as a zip. */
export const buildExport = async (
	workspace: Workspace,
	scope: ExportScope,
	includeFiles: boolean,
	zipName: string,
	/** Files read so far, from 0 to 1, as the export is packed. */
	onProgress?: (progress: number) => void
): Promise<Exported> => {
	const all = await listFiles(workspace.root);
	const existing = new Set(all);
	let linked = new Set<string>();
	if (scope.kind === "page" && includeFiles) {
		const pages = all.filter(
			(path) =>
				path === scope.path ||
				(scope.subpages && isWithin(path, childrenDirOf(scope.path)))
		);
		const texts = await Promise.all(
			pages
				.filter(isNotePath)
				.map(
					async (path) =>
						[
							path,
							await (await readFile(workspace.root, path))?.text(),
						] as const
				)
		);
		linked = new Set(
			texts
				.flatMap(([path, text]) => (text ? linkedPaths(path, text) : []))
				.filter((path) => existing.has(path))
		);
	}
	const paths = exportPaths(all, scope, includeFiles, linked);
	const pages = paths.filter(isNotePath).length;
	if (paths.length === 1 && scope.kind === "page") {
		const file = await readFile(workspace.root, paths[0] ?? "");
		onProgress?.(1);
		return {
			blob: new Blob([file ?? ""], { type: "text/markdown" }),
			name: `${fileNameFor(stemOf(scope.path))}.md`,
			pages,
		};
	}
	const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};
	let read = 0;
	onProgress?.(0);
	await Promise.all(
		paths.map(async (path) => {
			const file = await readFile(workspace.root, path);
			if (file) {
				entries[path] = [
					new Uint8Array(await file.arrayBuffer()),
					{ level: STORED.test(path) ? 0 : 6 },
				];
			}
			read += 1;
			onProgress?.(read / paths.length);
		})
	);
	if (paths.length === 0) {
		entries["README.md"] = [strToU8("No pages to export.\n"), { level: 6 }];
	}
	const zipped = zipSync(entries);
	return {
		blob: new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }),
		name: `${fileNameFor(zipName)}.zip`,
		pages,
	};
};

/** Saves a file to the browser's downloads. */
export const download = (blob: Blob, name: string): void => {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** One file to import, by its path inside the pick. */
export interface ImportEntry {
	data: Blob;
	path: string;
}

const isZip = (name: string): boolean => name.toLowerCase().endsWith(".zip");

/** A zip's files. Zips inside it open too, as Notion packs big exports as `Part-1.zip`, `Part-2.zip`... */
const unzipInto = (
	entries: ImportEntry[],
	bytes: Uint8Array,
	level: number
): void => {
	for (const [inner, data] of Object.entries(unzipSync(bytes))) {
		if (inner.endsWith("/")) {
			continue;
		}
		if (isZip(inner) && level < 2) {
			unzipInto(entries, data, level + 1);
		} else {
			entries.push({
				data: new Blob([data.buffer as ArrayBuffer]),
				path: cleanPath(inner),
			});
		}
	}
};

/** Files from a pick or a drop: zips open into their files, a folder pick keeps its paths. */
export const entriesFrom = async (
	files: Iterable<File>
): Promise<ImportEntry[]> => {
	const entries: ImportEntry[] = [];
	for (const file of files) {
		const path = cleanPath(file.webkitRelativePath || file.name);
		if (isZip(file.name)) {
			// biome-ignore lint/performance/noAwaitInLoops: zips open one at a time to bound memory
			unzipInto(entries, new Uint8Array(await file.arrayBuffer()), 0);
		} else {
			entries.push({ data: file, path });
		}
	}
	return entries.filter((entry) => !isJunkPath(entry.path));
};

const NOTION_TEXT = /\.(md|csv)$/i;

export interface NotionPlan {
	/** The pages made from databases, by path. */
	databases: string[];
	/** The converted files, ready for importEntries. */
	entries: ImportEntry[];
	pages: number;
	/** The pages and folders at the top of the export, by name. */
	top: string[];
}

/**
 * A Notion export ("Markdown & CSV") as Ground files: ids out of the names,
 * links rewritten, databases as database notes (fromNotion). Null when the files are
 * not a Notion export.
 */
export const planNotion = async (
	entries: readonly ImportEntry[]
): Promise<NotionPlan | null> => {
	if (!isNotionExport(entries.map((entry) => entry.path))) {
		return null;
	}
	const data = new Map(entries.map((entry) => [entry.path, entry.data]));
	const sources = await Promise.all(
		entries.map(async (entry) =>
			NOTION_TEXT.test(entry.path)
				? { path: entry.path, text: await entry.data.text() }
				: { path: entry.path }
		)
	);
	const result = fromNotion(sources);
	return {
		databases: result.databases,
		entries: result.files.map((file) => ({
			data:
				file.text === undefined
					? (data.get(file.from) ?? new Blob())
					: new Blob([file.text], { type: "text/markdown" }),
			path: file.path,
		})),
		pages: result.pages,
		top: result.top,
	};
};

const depth = (path: string): number => path.split("/").length;

export interface Imported {
	files: number;
	/** The first imported page at the top level, to open after the import. */
	first: string | null;
	pages: number;
	skipped: { path: string; reason: string }[];
}

/** What an entry writes: a page loses a first heading that repeats its title. */
const written = async (
	entry: ImportEntry,
	target: string
): Promise<Blob | string> =>
	isNotePath(target)
		? withoutTitleHeading(await entry.data.text(), [
				stemOf(entry.path),
				stemOf(target),
			])
		: entry.data;

/** Writes the entries into the workspace (planImport decides the paths), reporting each file written. */
export const importEntries = async (
	workspace: Workspace,
	entries: readonly ImportEntry[],
	onProgress: (done: number, total: number) => void
): Promise<Imported> => {
	const { targets } = planImport(
		entries.map((entry) => entry.path),
		await topNames(workspace)
	);
	const result: Imported = { files: 0, first: null, pages: 0, skipped: [] };
	const todo = entries.filter((entry) => targets.has(entry.path));
	let done = 0;
	onProgress(done, todo.length);
	for (const entry of todo) {
		const target = targets.get(entry.path) ?? entry.path;
		const page = isNotePath(target);
		// Attachments merge into the folder that is there: a name already used keeps the file there.
		// biome-ignore lint/performance/noAwaitInLoops: files are written in order so progress counts up
		const there = await readFile(workspace.root, target);
		if (there) {
			result.skipped.push({
				path: entry.path,
				reason: "A file with this name is already in the workspace",
			});
		} else {
			try {
				await writeText(workspace.root, target, await written(entry, target));
				if (page) {
					result.pages += 1;
					if (!result.first || depth(target) < depth(result.first)) {
						result.first = target;
					}
				} else {
					result.files += 1;
				}
			} catch (error) {
				result.skipped.push({
					path: entry.path,
					reason:
						error instanceof Error ? error.message : "Could not be written",
				});
			}
		}
		done += 1;
		onProgress(done, todo.length);
	}
	return result;
};
