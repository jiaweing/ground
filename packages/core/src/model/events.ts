import type { PageEntry } from "./page";

/**
 * Who made a Yjs update. Plain strings so every lane can add its own:
 * `file` (folder watcher), `local` (store operations), `ws:<connection>`
 * (editor WebSocket), `sync:<peer node id>`, `import`, `agent`, `plugin:<id>`.
 */
export type Origin = string;

export const ORIGIN_FILE = "file";
export const ORIGIN_LOCAL = "local";
export const ORIGIN_IMPORT = "import";
export const ORIGIN_AGENT = "agent";
export const wsOrigin = (connectionId: string): Origin => `ws:${connectionId}`;
export const syncOrigin = (peerId: string): Origin => `sync:${peerId}`;
export const pluginOrigin = (pluginId: string): Origin => `plugin:${pluginId}`;

/** Every Yjs update applied to any doc, after it is persisted. */
export interface DocUpdateEvent {
	docId: string;
	origin: Origin;
	update: Uint8Array;
}

export type TreeChangeKind =
	| "created"
	| "updated"
	| "moved"
	| "renamed"
	| "trashed"
	| "restored"
	| "deleted";

/** A page index change: created, renamed, moved, trashed, restored or deleted. */
export interface TreeChangeEvent {
	kind: TreeChangeKind;
	/** The entry after the change; for `deleted`, the last known entry. */
	page: PageEntry;
	/** The previous path when the file moved (rename, move, trash, restore). */
	previousPath?: string;
}

export type Unsubscribe = () => void;
