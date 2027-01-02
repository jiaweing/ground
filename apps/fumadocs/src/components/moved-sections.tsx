"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Sections that moved to a page of their own. The server never sees the part
 * of an address after `#`, so `public/_redirects` cannot send these on.
 */
const MOVED: Record<string, string> = {
	"/docs/agents#sync-from-the-terminal": "/docs/cli#sync-from-the-terminal",
	"/docs/agents#use-it-from-the-terminal": "/docs/cli#work-with-pages",
	"/docs/ask-ai#bring-your-own-model": "/docs/ai-models#connect-a-provider",
	"/docs/ask-ai#run-it-on-your-own-computer":
		"/docs/ai-models#run-it-on-your-own-computer",
	"/docs/ask-ai#write-with-ai": "/docs/ai-writing",
	"/docs/databases#filters-and-sorts": "/docs/database-filters",
	"/docs/databases#on-phones": "/docs/phone#databases",
	"/docs/databases#places-and-the-map": "/docs/database-map",
	"/docs/databases#views": "/docs/database-views",
	"/docs/download#seasonal-effects": "/docs/appearance#seasonal-effects",
	"/docs/editor#icon-and-cover": "/docs/icon-and-cover",
	"/docs/editor#links-images-and-files": "/docs/links-and-images",
	"/docs/editor#move-and-change-blocks": "/docs/blocks",
	"/docs/editor#on-a-phone": "/docs/phone#write",
	"/docs/editor#quotes-callouts-and-toggles":
		"/docs/blocks#quotes-callouts-and-toggles",
	"/docs/editor#select-blocks": "/docs/blocks#select-several-blocks",
	"/docs/files#export": "/docs/export",
	"/docs/files#import-markdown": "/docs/import",
	"/docs/files#open-a-markdown-folder":
		"/docs/workspaces#open-a-markdown-folder",
	"/docs/files#pdfs-office-files-and-media": "/docs/open-files",
	"/docs/files#several-folders": "/docs/workspaces#several-folders",
	"/docs/pages#on-a-phone": "/docs/phone#find-pages",
	"/docs/pages#the-sidebar": "/docs/sidebar",
	"/docs/pages#trash": "/docs/trash",
	"/docs/plugins#panels": "/docs/plugin-panels",
	"/docs/plugins#settings": "/docs/plugin-manifest#settings",
	"/docs/plugins#share-it": "/docs/plugin-publish",
	"/docs/plugins#the-code": "/docs/plugin-api",
	"/docs/plugins#the-manifest": "/docs/plugin-manifest",
	"/docs/plugins#the-network": "/docs/plugin-api#the-network",
	"/docs/plugins#when-something-goes-wrong":
		"/docs/plugin-build#when-something-goes-wrong",
	"/docs/plugins#write-a-plugin": "/docs/plugin-build",
	"/docs/search#search-by-meaning": "/docs/search-by-meaning",
};

const END_SLASH = /\/$/;

/** Sends an old link to a moved section on to its new page. */
export function MovedSections() {
	const pathname = usePathname();
	const router = useRouter();
	useEffect(() => {
		const page = pathname.replace(END_SLASH, "");
		const follow = () => {
			const to = MOVED[`${page}${window.location.hash}`];
			if (to) {
				router.replace(to);
			}
		};
		follow();
		window.addEventListener("hashchange", follow);
		return () => window.removeEventListener("hashchange", follow);
	}, [pathname, router]);
	return null;
}
