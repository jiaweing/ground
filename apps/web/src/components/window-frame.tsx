"use client";

import { useEffect } from "react";

import { isDesktop } from "@/lib/desktop-folder";

const PHONE = /Android|iPhone|iPad/i;
const MAC = /Macintosh/i;

/**
 * The desktop window has no system title bar (docs/design/app-ui.md, Desktop
 * window). This marks <html data-window> so the top bars make room: "mac"
 * for the traffic lights on the left, "controls" for the window buttons
 * that Windows and Linux get in the top right corner.
 */
export function WindowFrame() {
	useEffect(() => {
		if (!isDesktop() || PHONE.test(navigator.userAgent)) {
			return;
		}
		document.documentElement.dataset.window = MAC.test(navigator.userAgent)
			? "mac"
			: "controls";
	}, []);
	return null;
}
