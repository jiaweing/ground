import { workspacePath } from "./paths";

/**
 * A note's text around its front matter. Apart from front-matter.ts, so what
 * reads the page tree does not need the YAML parser.
 */

export interface SplitNote {
	body: string;
	/** The YAML between the `---` lines, null when there is no front matter. */
	yaml: string | null;
}

export const OPEN = "---\n";
const CLOSE_LINE = /^---[ \t]*$/;
const PATH_SEPARATOR = /[/\\]/;

/**
 * Splits a note (with `\n` line endings) into its front matter YAML and its
 * body. Front matter opens with `---` on the first line and closes with the
 * next `---` line; without a closing line the whole note is body.
 */
export const splitFrontMatter = (text: string): SplitNote => {
	if (!text.startsWith(OPEN)) {
		return { body: text, yaml: null };
	}
	let at = OPEN.length;
	while (at <= text.length) {
		const end = text.indexOf("\n", at);
		const lineEnd = end === -1 ? text.length : end;
		if (CLOSE_LINE.test(text.slice(at, lineEnd))) {
			return {
				body: end === -1 ? "" : text.slice(end + 1),
				yaml: text.slice(OPEN.length, at),
			};
		}
		if (end === -1) {
			break;
		}
		at = end + 1;
	}
	return { body: text, yaml: null };
};

export const nonEmpty = (value: string | null): string | null =>
	value === null || value.trim() === "" ? null : value;

/**
 * Notes for the editor renderer, which will show these values and Plate content:
 * - An icon without a path separator is text only (an emoji or an icon name), never a `src` or
 *   `href`; only a value that `workspacePath` accepts is an image.
 * - Link and media URLs in Plate values must be limited to `http:`, `https:`, `mailto:` and
 *   workspace paths.
 * - If math is rendered, KaTeX must be 0.18.2 or later.
 */
export const readIcon = (value: string | null): string | null => {
	const icon = nonEmpty(value);
	if (icon === null || !PATH_SEPARATOR.test(icon)) {
		return icon;
	}
	return workspacePath(icon);
};
