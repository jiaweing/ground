import { parseFrontMatter } from "./front-matter";
import { splitFrontMatter } from "./note-text";
import { type NoteHeader, PLAIN_HEADER } from "./quick-header";

/** The header in a note's front matter, given with its `---` lines. */
export const noteHeader = (head: string): NoteHeader => {
	if (head === "") {
		return PLAIN_HEADER;
	}
	const { yaml } = splitFrontMatter(head.replaceAll("\r\n", "\n"));
	if (yaml === null) {
		return PLAIN_HEADER;
	}
	const { meta } = parseFrontMatter(yaml);
	return {
		database: meta.database !== null,
		icon: meta.icon,
		order: meta.order,
		title: meta.title,
	};
};
