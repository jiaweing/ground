import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import "../index.css";
import Providers from "@/components/providers";
import { MARK_FIRST_VISIT } from "@/lib/first-visit";
import { WATCH_MISSING } from "@/lib/reload-missing";
import { THEME_COLOR } from "@/lib/theme-color";

const geistSans = Geist({
	subsets: ["latin"],
	variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
	subsets: ["latin"],
	variable: "--font-geist-mono",
});

export const metadata: Metadata = {
	description: "Local-first notes in a folder of Markdown files.",
	title: "Ground",
};

export const viewport: Viewport = {
	initialScale: 1,
	// Android: the keyboard shrinks the page, so the editing bar and menus sit above it.
	interactiveWidget: "resizes-content",
	themeColor: [
		{ color: THEME_COLOR.light, media: "(prefers-color-scheme: light)" },
		{ color: THEME_COLOR.dark, media: "(prefers-color-scheme: dark)" },
	],
	viewportFit: "cover",
	width: "device-width",
};

// The web app moved from its old workers.dev address (#43). In the page itself,
// before anything else runs, so the site needs no Worker in front of its files.
const MOVED = `if (location.hostname.endsWith(".workers.dev")) location.replace("https://app.ground.jiaweing.com" + location.pathname + location.search + location.hash)`;

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant written above */}
				<script dangerouslySetInnerHTML={{ __html: MOVED }} />
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from reload-missing.ts */}
				<script dangerouslySetInnerHTML={{ __html: WATCH_MISSING }} />
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant from first-visit.ts */}
				<script dangerouslySetInnerHTML={{ __html: MARK_FIRST_VISIT }} />
			</head>
			<body
				className={`${geistSans.variable} ${geistMono.variable} antialiased`}
			>
				<Providers>{children}</Providers>
			</body>
		</html>
	);
}
