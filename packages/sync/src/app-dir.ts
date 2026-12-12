import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { APP_IDENTIFIER } from "./constants";

export interface PlatformInfo {
	env: Record<string, string | undefined>;
	home: string;
	platform: NodeJS.Platform;
}

const currentPlatform = (): PlatformInfo => ({
	env: process.env,
	home: homedir(),
	platform: process.platform,
});

/**
 * The per-user data folder of the OS, outside any workspace: `%APPDATA%` on Windows,
 * `~/Library/Application Support` on macOS, `$XDG_DATA_HOME` or `~/.local/share` elsewhere.
 * A variable that is unset or not an absolute path is ignored.
 */
export const userDataDir = (info: PlatformInfo = currentPlatform()): string => {
	if (info.platform === "win32") {
		const appData = info.env.APPDATA;
		return appData && win32.isAbsolute(appData)
			? appData
			: win32.join(info.home, "AppData", "Roaming");
	}
	if (info.platform === "darwin") {
		return posix.join(info.home, "Library", "Application Support");
	}
	const xdg = info.env.XDG_DATA_HOME;
	return xdg && posix.isAbsolute(xdg)
		? xdg
		: posix.join(info.home, ".local", "share");
};

/**
 * Where device keys go when there is no keychain: the app's data folder (the one Tauri uses for
 * the desktop app), never the workspace, so a key does not travel with a vault synced by git,
 * iCloud or Obsidian.
 */
export const defaultKeyDir = (info: PlatformInfo = currentPlatform()): string =>
	(info.platform === "win32" ? win32 : posix).join(
		userDataDir(info),
		APP_IDENTIFIER,
		"sync-keys"
	);
