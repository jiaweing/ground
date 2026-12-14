import { type RefObject, useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { invoke, isComputerApp } from "@/lib/desktop-folder";
import { openDownload } from "@/lib/help";

/**
 * Updates of the desktop app on a computer. The Tauri shell
 * (src-tauri/src/update.rs) looks at the latest release, downloads a newer
 * version in the background and checks its signature; this file asks it to
 * look, shows the "Restart to update" prompt and keeps the state the Settings
 * dialog reads. The browser app and the phone app never call the shell here.
 */

/**
 * How this copy gets a newer version. `auto` downloads it and installs it on
 * a restart. `manual` is a copy from the Windows .msi, installed for all
 * users: it says that a new version is out and opens the download page.
 * `off` is a development build.
 */
export type UpdateMode = "auto" | "manual" | "off";

export interface AppUpdate {
	mode: UpdateMode;
	/** The newer version: downloaded and waiting for a restart in auto mode, out on the download page in manual mode. */
	newer: string | null;
	/** What the app is doing about updates right now. */
	phase: "checking" | "idle" | "installing";
	/** The running version; null until the shell answered, and outside the computer app. */
	version: string | null;
}

interface ShellStatus {
	mode: UpdateMode;
	newer: string | null;
	version: string;
}

/** The first look, once the app has settled after its start. */
const FIRST_CHECK_MS = 3000;
/** How often a running app looks again. */
const RECHECK_MS = 4 * 60 * 60 * 1000;
const TOAST_ID = "app-update";

const NONE: AppUpdate = {
	mode: "off",
	newer: null,
	phase: "idle",
	version: null,
};

let state = NONE;
const listeners = new Set<() => void>();

const set = (next: Partial<AppUpdate>): void => {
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

/** The running version and its update state. `version` stays null outside the computer app. */
export const useAppUpdate = (): AppUpdate =>
	useSyncExternalStore(
		subscribe,
		() => state,
		() => NONE
	);

/** Reads the running version and a waiting update from the shell. */
export const loadAppUpdate = async (): Promise<void> => {
	if (!isComputerApp()) {
		return;
	}
	const status = await invoke<ShellStatus>("update_status");
	set(status);
};

let looking: Promise<string | null> | null = null;

const look = async (): Promise<string | null> => {
	set({ phase: "checking" });
	try {
		const newer = await invoke<string | null>("update_fetch");
		set({ newer });
		return newer;
	} finally {
		set({ phase: "idle" });
		looking = null;
	}
};

/**
 * Looks for a newer release and, in auto mode, downloads it. Resolves with
 * the newer version, or null when this copy is the latest. Rejects when the
 * release could not be reached or the download failed its signature check.
 */
export const checkForUpdate = (): Promise<string | null> => {
	looking ??= look();
	return looking;
};

/** Saves the open page; set by the app shell so a restart never drops typed text. */
let saveOpenPage: RefObject<(() => Promise<void>) | null> | null = null;

/** Saves the open page, installs the downloaded update and starts the new version. */
export const installUpdate = async (): Promise<void> => {
	set({ phase: "installing" });
	toast.dismiss(TOAST_ID);
	try {
		await saveOpenPage?.current?.();
		await invoke("update_install");
	} catch {
		set({ phase: "idle" });
		toast.error("The update could not be installed", {
			action: {
				label: "Try again",
				onClick: () => {
					installUpdate().catch(() => undefined);
				},
			},
			id: TOAST_ID,
		});
	}
};

/** The version the prompt was last shown for, so "Later" holds until the next version. */
let offered: string | null = null;

const offer = (version: string): void => {
	if (offered === version) {
		return;
	}
	offered = version;
	const manual = state.mode === "manual";
	toast(manual ? `Ground ${version} is out` : `Ground ${version} is ready`, {
		action: manual
			? { label: "Download", onClick: openDownload }
			: {
					label: "Restart to update",
					onClick: () => {
						installUpdate().catch(() => undefined);
					},
				},
		cancel: { label: "Later", onClick: () => undefined },
		duration: Number.POSITIVE_INFINITY,
		id: TOAST_ID,
	});
};

/**
 * Keeps the computer app up to date: a look shortly after the start and every
 * few hours, and again when the network comes back after a failed look. A
 * downloaded update shows the "Restart to update" prompt once; after "Later"
 * it waits in Settings, General. `flush` saves the open page before a restart.
 * The shell's answer is read first, so the prompt knows this copy's mode.
 */
export function useUpdateWatch(
	flush: RefObject<(() => Promise<void>) | null>
): void {
	useEffect(() => {
		if (!isComputerApp()) {
			return;
		}
		saveOpenPage = flush;
		let failed = false;
		const run = async () => {
			try {
				await loadAppUpdate();
				const version = await checkForUpdate();
				failed = false;
				if (version) {
					offer(version);
				}
			} catch {
				failed = true;
			}
		};
		const online = () => {
			if (failed) {
				run();
			}
		};
		const first = window.setTimeout(run, FIRST_CHECK_MS);
		const again = window.setInterval(run, RECHECK_MS);
		window.addEventListener("online", online);
		return () => {
			window.clearTimeout(first);
			window.clearInterval(again);
			window.removeEventListener("online", online);
			saveOpenPage = null;
		};
	}, [flush]);
}
