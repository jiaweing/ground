"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";

import { THEME_COLOR } from "@/lib/theme-color";

/**
 * The phone browser's bars take the page colour. The tags in the layout follow
 * the system; the theme picked in Settings can differ, so this follows the app.
 */
export function ThemeColor() {
	const { resolvedTheme } = useTheme();
	useEffect(() => {
		if (!resolvedTheme) {
			return;
		}
		const color =
			resolvedTheme === "dark" ? THEME_COLOR.dark : THEME_COLOR.light;
		for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
			meta.removeAttribute("media");
			meta.setAttribute("content", color);
		}
	}, [resolvedTheme]);
	return null;
}
