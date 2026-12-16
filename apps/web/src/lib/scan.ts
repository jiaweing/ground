import { fileKindOf } from "@ground/core/files/kinds";
import {
	ATTACHMENTS_DIR,
	isIgnoredPath,
	isNotePath,
	joinPath,
} from "@ground/core/files/paths";
import {
	type NoteHeader,
	PLAIN_HEADER,
	quickHeader,
} from "@ground/core/files/quick-header";
import {
	buildTree,
	type NoteFile,
	noteHead,
	sameNotes,
	type TreeNode,
} from "@ground/core/files/tree";
import { type ScanOptions, scanDisk } from "@/lib/desktop-folder";
import { limited } from "@/lib/limit";

/**
 * Reading a folder's notes and files for the page tree. The desktop app scans in its
 * shell; here the browser walks the folder. Both read only the front matter
 * of each note, and only of notes that changed since the scan before.
 */

/** Folders and notes the browser reads at once. */
const AT_ONCE = 24;
/** Enough for nearly all front matter; a note with more is read whole. */
const HEAD_BYTES = 65_536;
/** A note changed more recently can change again without its time and size showing it. */
const SETTLED_MS = 3000;
/** How long front matter is parsed before the page gets a turn. */
const SLICE_MS = 12;

/** What the last scan of a folder found, so the next one only reads what changed. */
interface Scanned {
	headers: Map<string, NoteHeader>;
	heads: Map<string, { head: string; stamp: string }>;
	notes: NoteFile[];
	tree: TreeNode[];
}

const scans = new WeakMap<FileSystemDirectoryHandle, Scanned>();

export const entriesOf = (
	dir: FileSystemDirectoryHandle
): AsyncIterable<[string, FileSystemHandle]> =>
	(
		dir as unknown as {
			entries: () => AsyncIterable<[string, FileSystemHandle]>;
		}
	).entries();

const readHead = async (file: File): Promise<string> => {
	const whole = file.size <= HEAD_BYTES;
	const start = await (whole ? file : file.slice(0, HEAD_BYTES)).text();
	return noteHead(start, whole) ?? noteHead(await file.text(), true) ?? "";
};

/** Walks a folder in the browser, for its notes and the files Ground opens. A folder or note inside it that cannot be read is no reason to stop. */
const walk = async (
	root: FileSystemDirectoryHandle,
	{ onCount, signal }: ScanOptions
): Promise<Pick<Scanned, "heads" | "notes">> => {
	const known = scans.get(root)?.heads;
	const heads: Scanned["heads"] = new Map();
	const notes: NoteFile[] = [];
	const limit = limited(AT_ONCE);
	let count = 0;

	const readNote = async (handle: FileSystemFileHandle, path: string) => {
		let note: NoteFile = { head: "", path, stamp: "" };
		try {
			const file = await handle.getFile();
			const stamp = `${file.lastModified}-${file.size}`;
			const before = known?.get(path);
			const head = before?.stamp === stamp ? before.head : await readHead(file);
			note = { head, path, stamp };
			if (Date.now() - file.lastModified > SETTLED_MS) {
				heads.set(path, { head, stamp });
			}
		} catch {
			// The note still has its row; opening it says what is wrong.
		}
		notes.push(note);
		count += 1;
		onCount?.(count);
	};

	const readDir = async (dir: FileSystemDirectoryHandle, path: string) => {
		const entries = await limit(async () => {
			const found: [string, FileSystemHandle][] = [];
			for await (const entry of entriesOf(dir)) {
				found.push(entry);
			}
			return found;
		});
		await Promise.all(
			entries.map(async ([name, handle]) => {
				const entryPath = joinPath(path, name);
				if (
					signal?.aborted ||
					isIgnoredPath(entryPath) ||
					entryPath === ATTACHMENTS_DIR
				) {
					return;
				}
				if (handle.kind === "directory") {
					await readDir(handle as FileSystemDirectoryHandle, entryPath).catch(
						() => undefined
					);
				} else if (isNotePath(name)) {
					await limit(async () => {
						if (!signal?.aborted) {
							await readNote(handle as FileSystemFileHandle, entryPath);
						}
					});
				} else if (fileKindOf(name)) {
					// The view of an open file reads it; the tree only needs its name.
					notes.push({ head: "", path: entryPath, stamp: "" });
				}
			})
		);
	};

	await readDir(root, "");
	signal?.throwIfAborted();
	notes.sort((left, right) => (left.path < right.path ? -1 : 1));
	return { heads, notes };
};

/** Every note in a folder, by path, with its front matter and a stamp that changes when it does. */
export const scanNotes = async (
	root: FileSystemDirectoryHandle,
	options: ScanOptions = {}
): Promise<NoteFile[]> => {
	const onDisk = scanDisk(root, options);
	const found = onDisk ? await onDisk : (await walk(root, options)).notes;
	return found.filter(({ path }) => isNotePath(path));
};

const nextTurn = () => new Promise((resolve) => setTimeout(resolve));

/** The header of front matter that needs a YAML parser, which few notes do. */
const parseHeader = async (head: string): Promise<NoteHeader> => {
	const { noteHeader } = await import("@ground/core/files/note-header");
	return noteHeader(head);
};

/** The header of each front matter, a few at a time so the window keeps up. */
const readHeaders = async (
	notes: readonly NoteFile[],
	known: Scanned["headers"] | undefined,
	signal: AbortSignal | undefined
): Promise<Scanned["headers"]> => {
	const headers: Scanned["headers"] = new Map();
	let since = performance.now();
	for (const { head } of notes) {
		if (!headers.has(head)) {
			let header = known?.get(head) ?? quickHeader(head);
			if (!header) {
				// biome-ignore lint/performance/noAwaitInLoops: this waits once for the parser, and below to let the window draw
				header = await parseHeader(head);
			}
			headers.set(head, header);
		}
		if (performance.now() - since > SLICE_MS) {
			await nextTurn();
			signal?.throwIfAborted();
			since = performance.now();
		}
	}
	return headers;
};

/**
 * The page tree of a folder. The same object as last time when nothing in the
 * folder changed, so nothing that depends on it runs again.
 */
export const scanTree = async (
	root: FileSystemDirectoryHandle,
	options: ScanOptions = {}
): Promise<TreeNode[]> => {
	const onDisk = scanDisk(root, options);
	const { heads, notes } = onDisk
		? { heads: new Map(), notes: await onDisk }
		: await walk(root, options);
	const before = scans.get(root);
	if (before && sameNotes(before.notes, notes)) {
		scans.set(root, { ...before, heads });
		return before.tree;
	}
	const headers = await readHeaders(notes, before?.headers, options.signal);
	const tree = buildTree(
		notes.map(({ head, path }) => ({
			header: headers.get(head) ?? PLAIN_HEADER,
			path,
		}))
	);
	scans.set(root, { headers, heads, notes, tree });
	return tree;
};
