import { joinFrontMatter } from "@ground/core/files/front-matter";
import { splitFrontMatter, type SplitNote } from "@ground/core/files/note-text";

/**
 * The body of a page for plugins. Lines and marks are read as Ground reads
 * them when it opens the file, so what is no front matter here is none there.
 */

const LINE_END = /\r\n?/g;
const MARKS = /^\uFEFF+/;

const asRead = (text: string): string =>
	text.replace(MARKS, "").replace(LINE_END, "\n");

export const splitPage = (raw: string): SplitNote =>
	splitFrontMatter(asRead(raw));

export const bodyFrom = (text: string): string => {
	const lines = asRead(text);
	return lines === "" || lines.endsWith("\n") ? lines : `${lines}\n`;
};

/** The page `raw` with another body. Its front matter and line ends stay. */
export const withBody = (raw: string, body: string): string => {
	const { yaml } = splitPage(raw);
	const next = joinFrontMatter(yaml, body);
	if (splitPage(next).yaml !== yaml) {
		throw new Error("The text of a page cannot start with front matter.");
	}
	return raw.includes("\r\n") ? next.replaceAll("\n", "\r\n") : next;
};
