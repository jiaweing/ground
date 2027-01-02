/** What a plugin may take, so a broken or hostile one cannot fill the device or hold up the app. */

const KB = 1024;
const MB = 1024 * KB;

/** The files of a plugin. Nothing else in its folder, zip or release is read. */
export const PLUGIN_FILES = {
	main: "main.js",
	manifest: "manifest.json",
	styles: "styles.css",
} as const;

/** The largest size of each file, in bytes. */
export const FILE_LIMITS = {
	main: 5 * MB,
	manifest: 64 * KB,
	styles: 512 * KB,
} as const;

export const ZIP_LIMIT = 10 * MB;
export const ZIP_ENTRIES = 2000;
/** Plugins read from a workspace. */
export const PLUGINS_SHOWN = 100;

/** Commands, and panels, one plugin can add. */
export const ADDED_LIMIT = 50;
/** The HTML of a panel, in characters. */
export const HTML_LIMIT = 1_000_000;
/** The Markdown of a page a plugin writes, in characters. */
export const PAGE_LIMIT = 2_000_000;
/** What a plugin stores on the device, in characters of JSON. */
export const STORAGE_LIMIT = 64 * KB;
/** A question to the AI model with its instructions, in characters. */
export const QUESTION_LIMIT = 100_000;
export const REQUEST_LIMIT = MB;
export const REPLY_LIMIT = 10 * MB;
export const REQUEST_MS = 30_000;
