"use client";

import { useSyncExternalStore } from "react";

/**
 * How the desktop sidebar sits next to the page (docs/design/app-ui.md, Sidebar style).
 * standard: a flush panel; inset: the page is a rounded card on the sidebar fill;
 * floating: the sidebar is a rounded card over the page background.
 */
export type SidebarStyle = "standard" | "inset" | "floating";

export const SIDEBAR_STYLES: readonly SidebarStyle[] = [
	"standard",
	"inset",
	"floating",
];

const KEY = "ground:sidebar-style";
const EVENT = "ground:sidebar-style";

const isStyle = (value: unknown): value is SidebarStyle =>
	SIDEBAR_STYLES.includes(value as SidebarStyle);

const read = (): SidebarStyle => {
	try {
		const value = localStorage.getItem(KEY);
		return isStyle(value) ? value : "standard";
	} catch {
		return "standard";
	}
};

const subscribe = (onChange: () => void) => {
	const onStorage = (event: StorageEvent) => {
		if (event.key === KEY) {
			onChange();
		}
	};
	window.addEventListener(EVENT, onChange);
	window.addEventListener("storage", onStorage);
	return () => {
		window.removeEventListener(EVENT, onChange);
		window.removeEventListener("storage", onStorage);
	};
};

export const setSidebarStyle = (style: SidebarStyle) => {
	localStorage.setItem(KEY, style);
	window.dispatchEvent(new Event(EVENT));
};

/** The saved sidebar style, kept in step across components and tabs. */
export const useSidebarStyle = (): SidebarStyle =>
	useSyncExternalStore(subscribe, read, () => "standard");
