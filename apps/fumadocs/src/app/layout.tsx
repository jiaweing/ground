import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata, Viewport } from "next";

import "./global.css";
import { Geist } from "next/font/google";

import { appDescription, appName, siteUrl } from "@/lib/shared";

const geist = Geist({
	subsets: ["latin"],
});

export const metadata: Metadata = {
	applicationName: appName,
	description: appDescription,
	metadataBase: new URL(siteUrl),
	// A fallback card for any page without its own, such as a 404.
	openGraph: {
		images: [{ height: 630, url: "/og/docs/image.png", width: 1200 }],
		locale: "en_US",
		siteName: `${appName} Docs`,
		type: "website",
	},
	title: {
		default: `${appName} Docs`,
		template: `%s | ${appName} Docs`,
	},
	twitter: {
		card: "summary_large_image",
		images: ["/og/docs/image.png"],
	},
};

// On Android the page shrinks above the keyboard, so a bottom drawer with a
// search box stays in view while typing.
export const viewport: Viewport = {
	interactiveWidget: "resizes-content",
};

export default function Layout({ children }: LayoutProps<"/">) {
	return (
		<html className={geist.className} lang="en" suppressHydrationWarning>
			<head>
				{/* Page views go to our own Plausible (data.amajor.ai): no cookies, live site only. */}
				{process.env.NODE_ENV === "production" && (
					<script
						data-domain="docs-ground.amajor.ai"
						defer
						src="https://data.amajor.ai/js/script.outbound-links.js"
					/>
				)}
			</head>
			<body className="flex min-h-screen flex-col">
				{/* The site is static files, so search loads a prebuilt index. */}
				<RootProvider search={{ options: { type: "static" } }}>
					{children}
				</RootProvider>
			</body>
		</html>
	);
}
