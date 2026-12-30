"use client";

import { useSyncExternalStore } from "react";

/** Whether the "Report a problem" dialog is open. It opens from a menu, the palette, Settings and the error screen. */
let open = false;
const listeners = new Set<() => void>();

export const setReportOpen = (next: boolean): void => {
	open = next;
	for (const listener of listeners) {
		listener();
	}
};

export const openReport = (): void => setReportOpen(true);

const subscribe = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

export const useReportOpen = (): boolean =>
	useSyncExternalStore(
		subscribe,
		() => open,
		() => false
	);
