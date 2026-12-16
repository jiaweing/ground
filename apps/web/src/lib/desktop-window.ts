"use client";

import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void) => {
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, {
		attributeFilter: ["data-window"],
	});
	return () => observer.disconnect();
};

/** True in the desktop app, whose window has Ground's own title bar (WindowFrame). */
export const useDesktopWindow = (): boolean =>
	useSyncExternalStore(
		subscribe,
		() => document.documentElement.dataset.window !== undefined,
		() => false
	);
