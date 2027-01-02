/**
 * What a Ground plugin can do. A plugin's `main.js` runs in a worker of its
 * own, where `ground` is there as a global. It has no page, no network and no
 * files of its own: everything goes through `ground`, and Ground checks each
 * call against the permissions the user said yes to. A call that is not
 * allowed rejects with an `Error` that says what is missing.
 */

/** A page of the open workspace. */
export interface PageRef {
	/** Where its file is, as in `Projects/Launch plan.md`. */
	path: string;
	title: string;
}

export interface PageText extends PageRef {
	/** The page in Markdown, without its front matter. */
	text: string;
}

/** A value that JSON can hold. */
export type Json =
	| boolean
	| null
	| number
	| string
	| Json[]
	| { [key: string]: Json };

export interface Command {
	/** Its own within the plugin: lower-case letters, digits and hyphens. */
	id: string;
	/** What the command palette shows after the plugin's name. */
	name: string;
	run: () => Promise<void> | void;
}

/** Something the user did in a panel, on an element with `data-action`. */
export interface PanelAction {
	/** The `data-action` of the element. */
	action: string;
	/** Every form control in the panel with a `name`: text, or true and false for a checkbox. */
	fields: Record<string, boolean | string>;
	/** The element's `data-value`, or the value of the form control. */
	value: string;
}

export interface Panel {
	/** Its own within the plugin: lower-case letters, digits and hyphens. */
	id: string;
	/**
	 * Called when a button with `data-action` is pressed or a form control with
	 * `data-action` changes. The panel is drawn again when it is done.
	 */
	onAction?: (action: PanelAction) => Promise<void> | void;
	/**
	 * The panel in HTML, asked for when it opens, after each action and after
	 * `panels.refresh`. Scripts, links, frames and images from other places are
	 * taken out of it.
	 */
	render: () => Promise<string> | string;
	title: string;
}

export interface FetchOptions {
	body?: string;
	headers?: Record<string, string>;
	method?: "DELETE" | "GET" | "HEAD" | "PATCH" | "POST" | "PUT";
}

export interface FetchReply {
	headers: Record<string, string>;
	/** Whether the status is 200 to 299. */
	ok: boolean;
	status: number;
	text: string;
}

export interface PluginEvents {
	/** Another page was opened; null when nothing is open. Needs `read`. */
	"page-opened": PageRef | null;
	/** Pages were added, renamed, moved, removed or saved. Needs `read`. */
	"pages-changed": null;
	/** The user changed the plugin's settings. */
	"settings-changed": Settings;
}

/** The values of the settings in the manifest, by key. */
export type Settings = Record<string, boolean | number | string>;

export interface Ground {
	ai: {
		/** Asks the user's own AI model one question. Needs `ai`. */
		ask: (question: string, options?: { system?: string }) => Promise<string>;
	};
	commands: {
		/** Adds a command to the command palette. */
		add: (command: Command) => Promise<void>;
	};
	events: {
		/** Calls `listener` each time, until the function it returns is called. */
		on: <Name extends keyof PluginEvents>(
			name: Name,
			listener: (value: PluginEvents[Name]) => Promise<void> | void
		) => () => void;
	};
	net: {
		/**
		 * Fetches an `https` address on a host in the manifest's `network` list.
		 * Cookies are never sent, and a reply that redirects is an error.
		 */
		fetch: (address: string, options?: FetchOptions) => Promise<FetchReply>;
	};
	pages: {
		/** Makes a page at the top, or under the page at `parent`. Needs `write`. */
		create: (page: {
			parent?: string;
			text?: string;
			title: string;
		}) => Promise<PageRef>;
		/** The open page, or null. Needs `read`. */
		current: () => Promise<PageRef | null>;
		/** Every page. Needs `read`. */
		list: () => Promise<PageRef[]>;
		/** Needs `read`. */
		read: (path: string) => Promise<PageText>;
		/** Replaces the page's Markdown and keeps its front matter. Needs `write`. */
		write: (path: string, text: string) => Promise<void>;
	};
	panels: {
		/** Adds a panel, which opens from the command palette or with `open`. */
		add: (panel: Panel) => Promise<void>;
		/** Once after each time the user runs a command or acts in a panel. */
		open: (id: string) => Promise<void>;
		/** Draws the panel again when it is on screen. */
		refresh: (id: string) => Promise<void>;
	};
	plugin: {
		id: string;
		version: string;
	};
	settings: {
		get: () => Promise<Settings>;
	};
	/** Small values kept on this device for this workspace, 64 KB in all. */
	storage: {
		get: (key: string) => Promise<Json>;
		remove: (key: string) => Promise<void>;
		set: (key: string, value: Json) => Promise<void>;
	};
	ui: {
		/** Opens a page. Needs `read`. */
		openPage: (path: string) => Promise<void>;
		/** A short message at the bottom of the window. */
		toast: (message: string) => Promise<void>;
	};
}
