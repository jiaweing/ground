import { siteUrl } from "./shared";

/** Where a picture of the app is: `public/shots`, one file for each theme. */
export const shotPath = (name: string, theme: "dark" | "light"): string =>
	`/shots/${name}-${theme}.webp`;

const SHOT = /<Shot\b[^>]*\/>/g;
const NAME = /\bname="([^"]*)"/;
const ALT = /\balt="([^"]*)"/;
/** The tabs around pictures. Each picture says what it shows by itself. */
const TABS = /^[ \t]*<\/?Tabs?\b[^>]*>[ \t]*\n?/gm;

/** The Markdown copy of a page links the picture that the page shows. */
export const shotsAsMarkdown = (text: string): string =>
	text.replace(TABS, "").replace(SHOT, (tag) => {
		const name = NAME.exec(tag)?.[1];
		return name
			? `![${ALT.exec(tag)?.[1] ?? ""}](${siteUrl}${shotPath(name, "light")})`
			: "";
	});
