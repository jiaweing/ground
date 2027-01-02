import { type RefObject, useEffect } from "react";
import { afterStart } from "@/lib/after-start";
import { isComputerApp } from "@/lib/desktop-folder";
import { type Part, part } from "@/lib/parts";

/**
 * What only the app on a computer runs in the background, each in a file of
 * its own, so the web app and the first page never wait for it.
 */
const appUpdate = part(() => import("@/lib/app-update"));
const folderSync = part(() => import("@/lib/folder-sync"));

/** Runs `begin` in the computer app once the first page is on screen. Returns what ends it. */
const watch = <T>(
	from: Part<T>,
	begin: (loaded: T) => () => void
): (() => void) => {
	let closed = !isComputerApp();
	let end: (() => void) | null = null;
	if (!closed) {
		afterStart(() => {
			from.load().then(
				(loaded) => {
					if (!closed) {
						end = begin(loaded);
					}
				},
				() => undefined
			);
		});
	}
	return () => {
		closed = true;
		end?.();
	};
};

/** Keeps the computer app up to date. `flush` saves the open page before a restart. */
export const useUpdateWatch = (
	flush: RefObject<(() => Promise<void>) | null>
): void => {
	useEffect(
		() => watch(appUpdate, ({ watchUpdates }) => watchUpdates(flush)),
		[flush]
	);
};

/** Syncs the open folder when it is switched on for it, until another one opens. */
export const useSyncWatch = (folder: string): void => {
	useEffect(
		() => watch(folderSync, ({ watchSync }) => watchSync(folder)),
		[folder]
	);
};
