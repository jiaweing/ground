import { createGetUrl } from "fumadocs-core/source";

export const appName = "Ground";
export const appDescription =
	"How Ground works: local-first notes kept as a plain folder of Markdown files.";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";

/** Public address of the docs, for metadata that needs a full URL. */
export const siteUrl = "https://docs-ground.amajor.ai";

/** The web app the docs describe. */
export const appUrl = "https://ground-app.j14.workers.dev";

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
	const segments = [...page.slugs, "image.png"];

	return { segments, url: getImageUrl(segments, page.locale) };
}
