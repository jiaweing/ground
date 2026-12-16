"use client";

import { useSyncExternalStore } from "react";
import type { SeasonId } from "@/lib/seasons";

/**
 * Whether the desktop title bar shows the season (on by default, kept on this
 * computer), and the season Settings is previewing.
 */
const KEY = "ground:seasonal-effects";
const PREVIEW_MS = 5000;

const listeners = new Set<() => void>();
let preview: SeasonId | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

const changed = () => {
	for (const listener of listeners) {
		listener();
	}
};

const subscribe = (onChange: () => void) => {
	const onStorage = (event: StorageEvent) => {
		if (event.key === KEY) {
			onChange();
		}
	};
	listeners.add(onChange);
	window.addEventListener("storage", onStorage);
	return () => {
		listeners.delete(onChange);
		window.removeEventListener("storage", onStorage);
	};
};

const isOn = (): boolean => {
	try {
		return localStorage.getItem(KEY) !== "off";
	} catch {
		return true;
	}
};

export const setSeasonalEffects = (on: boolean) => {
	localStorage.setItem(KEY, on ? "on" : "off");
	changed();
};

/** Shows a season for five seconds, also on other dates and while the effects are off. */
export const previewSeason = (id: SeasonId) => {
	clearTimeout(timer);
	preview = id;
	timer = setTimeout(() => {
		preview = null;
		changed();
	}, PREVIEW_MS);
	changed();
};

export const useSeasonalEffects = (): boolean =>
	useSyncExternalStore(subscribe, isOn, () => true);

export const useSeasonPreview = (): SeasonId | null =>
	useSyncExternalStore(
		subscribe,
		() => preview,
		() => null
	);
