import { useSyncExternalStore } from "react";
import type { System } from "./release";

interface BrandNavigator extends Navigator {
	/** Chromium only: the system's name without the guesswork of the user agent text. */
	userAgentData?: { platform?: string };
}

const ANDROID = /android/i;
const APPLE_PHONE = /iphone|ipad|ipod/i;
const WINDOWS = /win/i;
const MAC = /mac/i;
const LINUX = /linux|x11|cros|chrome os/i;

/** The visitor's system, or null when the browser does not say. */
export const detectSystem = (): System | null => {
	const nav = navigator as BrandNavigator;
	const text = `${nav.userAgentData?.platform ?? ""} ${nav.userAgent}`;
	if (ANDROID.test(text)) {
		return "android";
	}
	// An iPad asks for desktop sites as a Mac; only it has a touch screen.
	if (APPLE_PHONE.test(text) || (MAC.test(text) && nav.maxTouchPoints > 1)) {
		return "ios";
	}
	if (WINDOWS.test(text)) {
		return "windows";
	}
	if (MAC.test(text)) {
		return "macos";
	}
	return LINUX.test(text) ? "linux" : null;
};

const never = () => () => undefined;

/**
 * The visitor's system. Null in the page built on the server and until the
 * browser has taken the page over, so both draw the same first picture.
 */
export const useSystem = (): System | null =>
	useSyncExternalStore(never, detectSystem, () => null);
