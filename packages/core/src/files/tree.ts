import { parseFrontMatter, splitFrontMatter } from "./front-matter";
import { compareTitles, nameKey, titleFromFile } from "./names";
import { compareOrder } from "./order";
import { NOTE_EXT } from "./paths";

/**
 * The page tree, from a flat list of the notes in a folder. Readers of a
 * folder only have to list its notes and the top of each one; what a page, a
 * subpage and a folder is (docs/format.md) is decided here.
 */

export interface TreeNode {
	/** Subpages; for a database, its rows. */
	children: TreeNode[];
	/** A database note (docs/format.md, Databases): its children are rows. */
	database: boolean;
	icon: string | null;
	kind: "folder" | "page";
	/** The `order` key: its place among siblings after a manual reorder. */
	order: string | null;
	/** Workspace path: `Notes/Plan.md` for a page, `Notes` for a folder. */
	path: string;
	title: string;
}

/** A note in a folder, as a scan of the folder finds it. */
export interface NoteFile {
	/** The note's front matter, with its `---` lines; "" without any. */
	head: string;
	/** Workspace path, as in `Notes/Plan.md`. */
	path: string;
	/** Changes when the file does: its time and size. */
	stamp: string;
}

/** What the tree shows of a note, read from its front matter. */
export interface NoteHeader {
	database: boolean;
	icon: string | null;
	order: string | null;
	title: string | null;
}

const PLAIN: NoteHeader = {
	database: false,
	icon: null,
	order: null,
	title: null,
};

/**
 * The front matter at the start of a note, with its `---` lines; "" without
 * any. `whole` says `text` is all of the note; null when it is not and the
 * front matter goes on past it.
 */
export const noteHead = (text: string, whole: boolean): string | null => {
	const note = text.replaceAll("\r\n", "\n");
	const { body, yaml } = splitFrontMatter(note);
	if (yaml === null) {
		return whole || !note.startsWith("---\n") ? "" : null;
	}
	// The closing line may go on past the cut, and then it does not close.
	return whole || body !== "" ? note.slice(0, note.length - body.length) : null;
};

/** The header in a note's front matter, given with its `---` lines. */
export const noteHeader = (head: string): NoteHeader => {
	if (head === "") {
		return PLAIN;
	}
	const { yaml } = splitFrontMatter(head.replaceAll("\r\n", "\n"));
	if (yaml === null) {
		return PLAIN;
	}
	const { meta } = parseFrontMatter(yaml);
	return {
		database: meta.database !== null,
		icon: meta.icon,
		order: meta.order,
		title: meta.title,
	};
};

/** The notes and folders directly in one folder. */
interface Level {
	dirs: Map<string, Level>;
	notes: { header: NoteHeader; path: string; stem: string }[];
}

const newLevel = (): Level => ({ dirs: new Map(), notes: [] });

const levelAt = (root: Level, dirs: readonly string[]): Level => {
	let level = root;
	for (const name of dirs) {
		let next = level.dirs.get(name);
		if (!next) {
			next = newLevel();
			level.dirs.set(name, next);
		}
		level = next;
	}
	return level;
};

const compareNodes = (left: TreeNode, right: TreeNode): number =>
	compareOrder(left.order, right.order) ||
	compareTitles(left.title, right.title);

const nodesOf = (level: Level, path: string): TreeNode[] => {
	const noteKeys = new Set(level.notes.map((note) => nameKey(note.stem)));
	const inside = new Map<string, TreeNode[]>();
	const nodes: TreeNode[] = [];
	for (const [name, dir] of level.dirs) {
		const dirPath = path === "" ? name : `${path}/${name}`;
		const children = nodesOf(dir, dirPath);
		const key = nameKey(name);
		if (noteKeys.has(key)) {
			inside.set(key, children);
		} else {
			nodes.push({
				children,
				database: false,
				icon: null,
				kind: "folder",
				order: null,
				path: dirPath,
				title: name,
			});
		}
	}
	for (const { header, path: notePath, stem } of level.notes) {
		nodes.push({
			children: inside.get(nameKey(stem)) ?? [],
			database: header.database,
			icon: header.icon,
			kind: "page",
			order: header.order,
			path: notePath,
			title: titleFromFile(stem, header.title),
		});
	}
	return nodes.sort(compareNodes);
};

/**
 * The tree of `notes`. A page's subpages are the notes in the folder with its
 * name; a folder shows only because it holds notes.
 */
export const buildTree = (
	notes: readonly { header: NoteHeader; path: string }[]
): TreeNode[] => {
	const root = newLevel();
	for (const { header, path } of notes) {
		const parts = path.split("/");
		const name = parts.pop() ?? "";
		levelAt(root, parts).notes.push({
			header,
			path,
			stem: name.slice(0, -NOTE_EXT.length),
		});
	}
	return nodesOf(root, "");
};

/** Whether two scans found the same notes, none of them changed. */
export const sameNotes = (
	left: readonly NoteFile[],
	right: readonly NoteFile[]
): boolean =>
	left.length === right.length &&
	left.every((note, index) => {
		const other = right[index];
		return (
			note.path === other?.path &&
			note.stamp === other.stamp &&
			note.head === other.head
		);
	});
