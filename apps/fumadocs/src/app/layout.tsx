import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata } from "next";

import "./global.css";
import { Inter } from "next/font/google";

import { appDescription, appName, siteUrl } from "@/lib/shared";

const inter = Inter({
	subsets: ["latin"],
});

export const metadata: Metadata = {
	applicationName: appName,
	description: appDescription,
	icons: { apple: "/ground-icon.png" },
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

export default function Layout({ children }: LayoutProps<"/">) {
	return (
		<html className={inter.className} lang="en" suppressHydrationWarning>
			<body className="flex min-h-screen flex-col">
				{/* The site is static files, so search loads a prebuilt index. */}
				<RootProvider search={{ options: { type: "static" } }}>
					{children}
				</RootProvider>
			</body>
		</html>
	);
}
