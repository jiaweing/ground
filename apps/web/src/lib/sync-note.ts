import { useSyncExternalStore } from "react";

/**
 * What the save state says about sync, or null. Here by itself, so the window
 * starts without what runs sync (lib/folder-sync.ts), which sets it.
 */
let note: string | null = null;
const listeners = new Set<() => void>();

export const setSyncNote = (next: string | null): void => {
	note = next;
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

export const useSyncNote = (): string | null =>
	useSyncExternalStore(
		subscribe,
		() => note,
		() => null
	);
