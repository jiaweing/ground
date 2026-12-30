"use client";

import { storedChoice } from "@/lib/stored-choice";

/**
 * How the desktop sidebar sits next to the page (docs/design/app-ui.md, Sidebar style).
 * standard: a flush panel; inset: the page is a rounded card on the sidebar fill;
 * floating: the sidebar is a rounded card over the page background.
 */
export type SidebarStyle = "standard" | "inset" | "floating";

export const SIDEBAR_STYLES = [
	"standard",
	"inset",
	"floating",
] as const satisfies readonly SidebarStyle[];

export const { set: setSidebarStyle, useChoice: useSidebarStyle } =
	storedChoice<SidebarStyle>("ground:sidebar-style", SIDEBAR_STYLES);
