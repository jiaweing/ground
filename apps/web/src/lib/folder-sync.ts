import type { FolderSyncStatus } from "@ground/sync/folder-sync";
import { useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { afterStart } from "@/lib/after-start";
import { invoke, isComputerApp } from "@/lib/desktop-folder";
import { folderChanged } from "@/lib/folder-changes";
import { OWN_PAGES } from "@/lib/workspaces";

/**
 * Sync of the open folder with paired devices, in the computer app. The shell
 * (src-tauri/src/sync.rs) downloads the sync program on first use, runs it and
 * passes its lines on; this file keeps what they say for the settings, the
 * pairing dialog and the top bar. Each folder is switched on by itself, and
 * only the open one syncs.
 */

/** What the sync program can be asked (apps/cli/src/sync-lines.ts). */
export type SyncRequest =
	| { code: string; do: "enter-code" }
	| { do: "cancel" | "confirm" | "show-code" }
	| { do: "remove"; id: string }
	| { do: "rename"; name: string };

export interface SyncFailure {
	message: string;
	/** `key-missing` is a folder that was paired elsewhere, or a copy of one. */
	reason: "busy" | "key-missing" | "other";
}

export interface FolderSyncState {
	/** The download of the sync program. `total` is 0 until its size is known. */
	download: { loaded: number; total: number } | null;
	failure: SyncFailure | null;
	/** The folder that syncs, or should; null while sync is off. */
	folder: string | null;
	/** What the sync program says; null until it runs, and after it ended. */
	status: FolderSyncStatus | null;
}

type SyncLine =
	| { loaded: number; total: number; type: "download" }
	| { message: string; reason: SyncFailure["reason"]; type: "failed" }
	| { message: string; type: "problem" }
	| { status: FolderSyncStatus; type: "status" }
	| { type: "stopped" };

/** The part of Tauri's own script (`withGlobalTauri`) that carries the lines. */
interface TauriWindow extends Window {
	__TAURI__?: {
		event?: {
			listen?: (
				name: string,
				handler: (event: { payload: { folder: string; line: string } }) => void
			) => Promise<() => void>;
		};
	};
}

const OFF: FolderSyncState = {
	download: null,
	failure: null,
	folder: null,
	status: null,
};

const keyOf = (folder: string) => `ground:sync:${folder}`;

let state = OFF;
/** Goes up with every start and stop, so the answer to an older start is left alone. */
let turn = 0;
const listeners = new Set<() => void>();

const set = (next: Partial<FolderSyncState>): void => {
	state = { ...state, ...next };
	for (const listener of listeners) {
		listener();
	}
};

const subscribe = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const useFolderSync = (): FolderSyncState =>
	useSyncExternalStore(
		subscribe,
		() => state,
		() => OFF
	);

/** Whether a workspace can sync: a folder in the computer app. Ground's own pages are not files on disk. */
export const canSyncFolder = (folder: string): boolean =>
	isComputerApp() && folder !== OWN_PAGES.id;

const fail = (failure: SyncFailure): void =>
	set({ download: null, failure, status: null });

const take = (text: string): void => {
	const line: SyncLine = JSON.parse(text);
	switch (line.type) {
		case "download": {
			set({ download: { loaded: line.loaded, total: line.total } });
			return;
		}
		case "failed": {
			fail({ message: line.message, reason: line.reason });
			return;
		}
		case "problem": {
			toast.error(line.message);
			return;
		}
		case "stopped": {
			// After "failed" the program ends as well: what it said stays.
			if (!state.failure) {
				fail({ message: "Sync stopped.", reason: "other" });
			}
			return;
		}
		default: {
			const before = state.status?.files.changes ?? 0;
			set({ download: null, failure: null, status: line.status });
			if (line.status.files.changes > before) {
				folderChanged();
			}
		}
	}
};

let listening: Promise<unknown> | null = null;

/** Hears the shell from now on; once for the life of the page. */
const listen = (): Promise<unknown> => {
	listening ??= Promise.resolve(
		(window as TauriWindow).__TAURI__?.event?.listen?.(
			"sync",
			({ payload: { folder, line } }) => {
				if (folder === state.folder) {
					take(line);
				}
			}
		)
	);
	return listening;
};

const start = async (folder: string, fresh = false): Promise<void> => {
	turn += 1;
	const mine = turn;
	set({ ...OFF, folder });
	try {
		await listen();
		// The last line, when sync runs already, as after a reload of the page.
		const line = await invoke<string | null>("sync_start", { folder, fresh });
		if (mine === turn && line && !state.status) {
			take(line);
		}
	} catch (error) {
		if (mine === turn) {
			fail({
				message: error instanceof Error ? error.message : String(error),
				reason: "other",
			});
		}
	}
};

const stop = (): void => {
	turn += 1;
	set(OFF);
	invoke("sync_stop").catch(() => undefined);
};

/** Switches sync on for the open folder, now and each time it opens. */
export const turnSyncOn = (folder: string): void => {
	localStorage.setItem(keyOf(folder), "on");
	start(folder);
};

/** Switches it off. The paired devices stay paired. */
export const turnSyncOff = (folder: string): void => {
	localStorage.removeItem(keyOf(folder));
	stop();
};

/** Starts sync again after it failed; `fresh` pairs the folder anew, as a new device. */
export const restartSync = (folder: string, fresh = false): void => {
	start(folder, fresh);
};

/** Asks the sync program for something. Its next status shows the result. */
export const askSync = (request: SyncRequest): void => {
	invoke("sync_send", { folder: state.folder, line: request }).catch(
		(error: unknown) => {
			toast.error(String(error));
		}
	);
};

/** Syncs the open folder when it is switched on for it, until another one opens. */
export const useSyncWatch = (folder: string): void => {
	useEffect(() => {
		if (!canSyncFolder(folder)) {
			return;
		}
		let closed = false;
		afterStart(() => {
			if (
				!closed &&
				state.folder !== folder &&
				localStorage.getItem(keyOf(folder)) === "on"
			) {
				start(folder);
			}
		});
		return () => {
			closed = true;
			if (state.folder === folder) {
				stop();
			}
		};
	}, [folder]);
};

/** What the save state says about sync, or null for a folder that syncs with no device. */
export const syncNote = ({
	failure,
	folder,
	status,
}: FolderSyncState): string | null => {
	if (folder !== null && failure) {
		return "Sync stopped, see Settings > Sync";
	}
	if (!status || status.devices.length === 0) {
		return null;
	}
	if (status.files.paused) {
		return "Sync is paused, the notes are not in the folder";
	}
	const { length } = status.devices;
	const online = status.devices.filter((device) => device.online).length;
	return online > 0
		? `${online} of ${length} ${length === 1 ? "device" : "devices"} online`
		: "No devices online, edits sync when one is back";
};
