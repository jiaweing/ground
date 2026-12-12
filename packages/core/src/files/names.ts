import { UNTITLED } from "../model/page";
import { stripHiddenChars } from "../text/hidden";
import { attachmentPath } from "./paths";

/**
 * Titles and file names, per docs/format.md "Titles and file names". A title
 * becomes a file name stem; the stem plus `.md` is the note's file name.
 */

/** Windows forbids the first nine, Obsidian links break on `# ^ [ ]`. */
const FORBIDDEN = /[\\/:*?"<>|#^[\]\p{Cc}]/gu;
const SPACES = /\s+/g;
const EDGE_DOTS_SPACES = /^[.\s]+|[.\s]+$/g;
/** Device names Windows reserves, `COM0`, `LPT0`, superscript digits and `CONIN$` included. */
const DEVICE_NAME =
	/^(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i;
const EXTENSION = /^(.*?)(\.[^.\s]{1,16})$/;
const SUFFIX = /^(.*) (\d+)$/;

/** Longest stem, in UTF-16 units, so the name stays under every file system limit. */
export const MAX_STEM_LENGTH = 180;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The longest run of whole graphemes that fits in `limit` UTF-16 units. */
const truncate = (value: string, limit: number): string => {
	if (value.length <= limit) {
		return value;
	}
	let out = "";
	for (const { segment } of graphemes.segment(value)) {
		if (out.length + segment.length > limit) {
			break;
		}
		out += segment;
	}
	return out;
};

const tidy = (value: string): string =>
	value.replace(SPACES, " ").replace(EDGE_DOTS_SPACES, "");

/** True for `CON`, `nul`, `COM1`, `CONIN$`... also with an extension (`CON.backup`), as Windows reserves both. */
export const isReservedName = (stem: string): boolean =>
	DEVICE_NAME.test((stem.split(".")[0] ?? "").trim());

/** Steps 1 to 4: the file name stem for a title (no de-duplication). */
export const fileStemForTitle = (title: string): string => {
	let stem = tidy(title.replace(FORBIDDEN, " "));
	if (isReservedName(stem)) {
		stem = `_${stem}`;
	}
	stem = tidy(truncate(stem, MAX_STEM_LENGTH));
	return stem === "" ? UNTITLED : stem;
};

/** How siblings compare: case-insensitive and Unicode-normalized, as Windows and macOS do. */
export const nameKey = (name: string): string =>
	name.normalize("NFC").toLowerCase();

/** ` 1`, ` 2`... appended within the length limit. */
const withSuffix = (stem: string, count: number): string => {
	const suffix = ` ${count}`;
	return `${tidy(truncate(stem, MAX_STEM_LENGTH - suffix.length))}${suffix}`;
};

/**
 * Step 5: `stem`, or `stem 1`, `stem 2`... the first one whose `nameKey` is
 * not in `taken`. `taken` holds the keys of the sibling stems.
 */
export const uniqueStem = (
	stem: string,
	taken: ReadonlySet<string>
): string => {
	if (!taken.has(nameKey(stem))) {
		return stem;
	}
	for (let count = 1; ; count += 1) {
		const candidate = withSuffix(stem, count);
		if (!taken.has(nameKey(candidate))) {
			return candidate;
		}
	}
};

export interface NamedTitle {
	/** The file name stem, unique among the siblings. */
	stem: string;
	/** The title, with the same ` 1` suffix as the stem when de-duplication added one. */
	title: string;
}

/**
 * The stem a title gets among siblings whose stems are `siblings`, and the
 * title that goes with it: a clash adds ` 1`, ` 2`... to both.
 */
export const nameForTitle = (
	title: string,
	siblings: Iterable<string>
): NamedTitle => {
	const taken = new Set<string>();
	for (const sibling of siblings) {
		taken.add(nameKey(sibling));
	}
	const base = fileStemForTitle(title);
	const stem = uniqueStem(base, taken);
	if (stem === base) {
		return { stem, title: title === "" ? stem : title };
	}
	const suffix = stem.slice(stem.lastIndexOf(" "));
	return { stem, title: `${title === "" ? UNTITLED : title}${suffix}` };
};

/**
 * The title of a note: the front matter `title:` while it still maps to the
 * file name, otherwise the file name (it was renamed outside Ground).
 */
export const titleFromFile = (
	stem: string,
	frontMatterTitle: string | null | undefined
): string => {
	if (!frontMatterTitle) {
		return stem;
	}
	if (fileStemForTitle(frontMatterTitle) === stem) {
		return frontMatterTitle;
	}
	const suffixed = SUFFIX.exec(frontMatterTitle);
	const base = suffixed?.[1];
	const count = Number(suffixed?.[2]);
	return base !== undefined &&
		withSuffix(fileStemForTitle(base), count) === stem
		? frontMatterTitle
		: stem;
};

/** The `title:` front matter value a title needs: set only when the file name cannot hold it. */
export const titleKeyFor = (title: string, stem: string): string | null =>
	title === "" || title === stem ? null : title;

const collator = new Intl.Collator(undefined, {
	numeric: true,
	sensitivity: "base",
});

/** Natural order of titles (`Note 2` before `Note 10`), for siblings without an `order`. */
export const compareTitles = (left: string, right: string): number =>
	collator.compare(left, right) || (left < right ? -1 : Number(left > right));

/** Splits `cover.png` into `cover` and `.png`; names without an extension keep an empty one. */
export const splitExtension = (
	name: string
): { extension: string; stem: string } => {
	const match = EXTENSION.exec(name);
	return match
		? { extension: (match[2] ?? "").toLowerCase(), stem: match[1] ?? "" }
		: { extension: "", stem: name };
};

/**
 * A readable, unique attachment file name: `cover.png`, then `cover 1.png`
 * on a clash. `taken` holds the `nameKey` of every name in the folder.
 * Hidden characters are stripped, not refused: a paste or a peer's name still
 * lands, just without the characters that could disguise it.
 */
export const attachmentFileName = (
	name: string,
	taken: ReadonlySet<string>
): string => {
	const { extension, stem } = splitExtension(stripHiddenChars(name).trim());
	const cleaned = extension.replace(FORBIDDEN, "");
	// `x./` would leave a bare `.`, a trailing dot Windows drops.
	const safeExtension = cleaned === "." ? "" : cleaned;
	const base = fileStemForTitle(stem === "" ? "attachment" : stem);
	if (!taken.has(nameKey(`${base}${safeExtension}`))) {
		return `${base}${safeExtension}`;
	}
	for (let count = 1; ; count += 1) {
		const candidate = `${withSuffix(base, count)}${safeExtension}`;
		if (!taken.has(nameKey(candidate))) {
			return candidate;
		}
	}
};

/**
 * Where an attachment named `name` goes: always a single safe file name under
 * `attachments/`, whatever `name` holds, so a name from a peer or a paste can
 * never pick the folder. `taken` is as for `attachmentFileName`.
 */
export const attachmentPathFor = (
	name: string,
	taken: ReadonlySet<string>
): string => attachmentPath(attachmentFileName(name, taken));
