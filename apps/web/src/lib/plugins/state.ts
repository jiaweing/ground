import type { PluginEvents } from "@ground/plugin-api/api";
import type { Manifest } from "@ground/plugin-api/manifest";
import { useSyncExternalStore } from "react";
import type { Workspace } from "@/lib/workspace";

/**
 * What the app shows of plugins: what they added to the palette, the open
 * panel and the list in the settings. Light on purpose, as the palette and the
 * window read it: what runs plugins (host.ts) is fetched after the start.
 */

/** A command or panel in the palette. */
export interface PluginAction {
	/** Its own among all the plugins. */
	key: string;
	label: string;
	run: () => void;
}

export interface OpenPanel {
	act: (action: {
		action: string;
		fields: Record<string, boolean | string>;
		value: string;
	}) => void;
	/** Null until the plugin has drawn it. */
	html: string | null;
	id: string;
	plugin: string;
	pluginName: string;
	styles: string;
	title: string;
}

/** A plugin in the settings. */
export interface PluginRow {
	/** What the switch has to name to turn this one on, and no other. */
	hash: string | null;
	id: string;
	/** Null when the folder holds nothing that can run. */
	manifest: Manifest | null;
	on: boolean;
	/** What keeps it from running, or what went wrong last. */
	problem: string | null;
	/** The GitHub repo it came from. */
	repo: string | null;
	values: PluginEvents["settings-changed"];
}

interface Plugins {
	actions: PluginAction[];
	panel: OpenPanel | null;
	/** Null until the workspace has been looked at. */
	rows: PluginRow[] | null;
	/** Whether looking at the workspace failed. */
	unread: boolean;
}

const NONE: Plugins = { actions: [], panel: null, rows: null, unread: false };

let state = NONE;
const listeners = new Set<() => void>();
const savedListeners = new Set<() => void>();

export const setPlugins = (change: Partial<Plugins>): void => {
	state = { ...state, ...change };
	for (const listener of listeners) {
		listener();
	}
};

export const clearPlugins = (): void => setPlugins(NONE);

export const openPanelNow = (): OpenPanel | null => state.panel;

export const usePlugins = (): Plugins =>
	useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => state,
		() => NONE
	);

/** Says that a page was saved. */
export const pageSaved = (): void => {
	for (const listener of savedListeners) {
		listener();
	}
};

export const onPageSaved = (listener: () => void): (() => void) => {
	savedListeners.add(listener);
	return () => {
		savedListeners.delete(listener);
	};
};

/** Where each workspace's plugins that are on are kept (grants.ts). */
export const GRANTS_KEY = "ground:plugins";
const ON = '"on":true';

/** Whether any plugin may be on, without reading what is stored about them. */
export const anyPluginOn = ({ id }: Workspace): boolean =>
	localStorage.getItem(`${GRANTS_KEY}:${id}`)?.includes(ON) ?? false;
