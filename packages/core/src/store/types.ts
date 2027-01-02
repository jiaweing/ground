import type { Doc } from "yjs";
import type { AssetMeta } from "../model/asset";
import type { PageValue } from "../model/content";
import type {
	DatabaseSchema,
	PropertyValue,
	RowValues,
} from "../model/database";
import type {
	DocUpdateEvent,
	Origin,
	TreeChangeEvent,
	Unsubscribe,
} from "../model/events";
import type { Cover, PageEntry, PageMetaPatch } from "../model/page";
import type { DatabaseRow } from "../model/query";
import type { TreeNode } from "../model/tree";
import type { View, ViewInput } from "../model/view";

/**
 * Markdown body (no front matter) to and from a Plate value. Implemented by
 * `@ground/markdown`; core never parses Markdown blocks itself.
 */
export interface MarkdownCodec {
	parse: (markdown: string) => PageValue;
	serialize: (value: PageValue) => string;
}

/** A file that sync received. */
export type ReceivedAsset = Pick<AssetMeta, "hash" | "name" | "size"> & {
	/** The workspace folder it goes to; `attachments` without one. */
	folder?: string;
};

export interface CreatePageInput {
	cover?: Cover | null;
	icon?: string | null;
	/** Fixed id, for import and sync. Generated when omitted. */
	id?: string;
	/** Position among live siblings; omitted appends at the end. */
	index?: number;
	/** Initial body as Markdown; ignored when `value` is given. */
	markdown?: string;
	parentId?: string | null;
	/** Front matter properties; for database rows, values by property name. */
	props?: Record<string, PropertyValue>;
	template?: boolean;
	/** Made unique among siblings ("Untitled 1"), like Obsidian. */
	title?: string;
	value?: PageValue;
}

export interface CreateDatabaseInput
	extends Omit<CreatePageInput, "markdown" | "value"> {
	schema?: DatabaseSchema;
	views?: ViewInput[];
}

export interface MovePageInput {
	/** Position among the new siblings; omitted appends at the end. */
	index?: number;
	parentId: string | null;
}

export interface DatabaseInfo {
	page: PageEntry;
	schema: DatabaseSchema;
	views: View[];
}

export interface WorkspaceStore {
	addView: (databaseId: string, view: ViewInput, origin?: Origin) => View;
	/** Apply a Yjs update; a doc not in the store yet is created from it (sync). */
	applyUpdate: (docId: string, update: Uint8Array, origin: Origin) => void;
	close: () => Promise<void>;
	createDatabase: (input: CreateDatabaseInput, origin?: Origin) => PageEntry;
	createPage: (input: CreatePageInput, origin?: Origin) => PageEntry;
	/** Permanently remove a page, its children, its doc and its file. */
	deletePage: (id: string) => void;
	duplicatePage: (id: string, origin?: Origin) => PageEntry;
	/** Full state, or the diff a peer with `stateVector` is missing. */
	encodeState: (docId: string, stateVector?: Uint8Array) => Uint8Array;
	encodeStateVector: (docId: string) => Uint8Array;
	findByPath: (path: string) => PageEntry | null;
	/** Live pages with this title, case-insensitive, as `[[links]]` resolve. */
	findByTitle: (title: string) => PageEntry[];
	/** Write every pending file now. */
	flush: () => Promise<void>;
	getAsset: (hash: string) => Promise<Uint8Array | null>;
	getAssetMeta: (hash: string) => AssetMeta | null;
	getDatabase: (id: string) => DatabaseInfo;
	/** The live Y.Doc of a page; updates on it persist and mirror to files. */
	getDoc: (id: string) => Doc;
	getMarkdown: (id: string) => string;
	getPage: (id: string) => PageEntry | null;
	getProps: (id: string) => RowValues;
	getValue: (id: string) => PageValue;
	/** Every attachment in the workspace (for sync). */
	listAssets: () => AssetMeta[];
	/** Every doc id in the store, trashed included (for sync). */
	listDocIds: () => string[];
	listPages: (options?: { trashed?: boolean }) => PageEntry[];
	listRows: (databaseId: string, viewId?: string) => DatabaseRow[];
	movePage: (id: string, input: MovePageInput, origin?: Origin) => PageEntry;
	/** An attachment was added, by `putAsset` or a file appearing (for sync). */
	onAsset: (listener: (asset: AssetMeta) => void) => Unsubscribe;
	onTreeChange: (listener: (event: TreeChangeEvent) => void) => Unsubscribe;
	onUpdate: (listener: (event: DocUpdateEvent) => void) => Unsubscribe;
	/**
	 * Adds an attachment. `name` is only a wish: the file goes to `attachmentPathFor(name, taken)`,
	 * a safe, unique name under `attachments/`, so a name from a peer never picks the path.
	 */
	putAsset: (bytes: Uint8Array, name: string) => Promise<AssetMeta>;
	/**
	 * `putAsset` for a file already on disk in the same workspace (sync's received asset): it is
	 * moved into `folder`, or `attachments/` without one, and never replaces a file there. It is
	 * never read into memory. The caller has checked the file against `hash` and `size`, and that
	 * `folder` is a plain one inside the workspace; the source path is gone afterwards.
	 * The target is never derived from `sourcePath`, and a `sourcePath` outside `<syncDir>/partial`
	 * (`.ground/sync/partial/`) must be refused, so no caller can move an arbitrary file into the workspace.
	 */
	putAssetFile: (
		sourcePath: string,
		asset: ReceivedAsset
	) => Promise<AssetMeta>;
	removeView: (databaseId: string, viewId: string, origin?: Origin) => void;
	/** Renames the file and fixes `[[links]]` to it in other pages. */
	renamePage: (id: string, title: string, origin?: Origin) => PageEntry;
	/** Find an attachment by embed name (`cover.png`) or workspace path. */
	resolveAsset: (nameOrPath: string) => AssetMeta | null;
	restorePage: (id: string, origin?: Origin) => PageEntry;
	readonly root: string;
	setMarkdown: (id: string, markdown: string, origin?: Origin) => void;
	setProps: (
		id: string,
		patch: Record<string, PropertyValue>,
		unset?: string[],
		origin?: Origin
	) => void;
	/** Replace the schema; renamed properties rename their keys in every row. */
	setSchema: (
		databaseId: string,
		schema: DatabaseSchema,
		origin?: Origin
	) => void;
	setValue: (id: string, value: PageValue, origin?: Origin) => void;
	trashPage: (id: string, origin?: Origin) => PageEntry;
	tree: () => TreeNode[];
	updatePage: (id: string, patch: PageMetaPatch, origin?: Origin) => PageEntry;
	updateView: (
		databaseId: string,
		viewId: string,
		patch: Partial<ViewInput>,
		origin?: Origin
	) => View;
}

export interface OpenWorkspaceOptions {
	codec: MarkdownCodec;
	/** Absolute path of the workspace folder; created when missing. */
	root: string;
	/** Watch the folder for external edits (default true). */
	watch?: boolean;
	/** Debounce before a changed page is written to its file, ms (max 300). */
	writeDelayMs?: number;
}

export class StoreError extends Error {
	readonly code: "not-found" | "invalid" | "conflict";
	constructor(code: StoreError["code"], message: string) {
		super(message);
		this.code = code;
		this.name = "StoreError";
	}
}
