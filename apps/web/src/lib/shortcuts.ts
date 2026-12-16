const onMac = (): boolean =>
	typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** A key with Ctrl, or with ⌘ on a Mac: `Ctrl K`, `⌘K`. */
const withCtrl = (key: string) => (): string =>
	onMac() ? `⌘${key}` : `Ctrl ${key}`;

/** Search and commands. */
export const paletteShortcut = withCtrl("K");
/** Ask AI. */
export const askShortcut = withCtrl("J");
export const settingsShortcut = withCtrl(",");
export const sidebarShortcut = withCtrl("\\");
export const createShortcut = (): string =>
	onMac() ? "⌘ Enter" : "Ctrl Enter";
