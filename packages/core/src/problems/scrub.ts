/**
 * Takes private text out of an error message or a log line. Page text, page
 * and file names, addresses and keys must never reach an error report, so this
 * removes too much rather than too little.
 */

/** The property name in "Cannot read properties of undefined (reading 'map')" comes from the code. */
const PROPERTY = /\((reading|setting) '([\w$]{1,40})'\)/g;
const KEPT_PROPERTY = /\((reading|setting) \[([\w$]{1,40})\]\)/g;
const QUOTED = [
	/"(?:[^"\\\n]|\\.)*"/g,
	/`[^`\n]*`/g,
	/\u201c[^\u201d\n]*\u201d/g,
	/\u2018[^\u2019\n]*\u2019/g,
	// Not the apostrophe in "can't": a quote starts after a space or a bracket.
	/(?<!\w)'[^'\n]*'/g,
];
/** A quote that never closes: a message cut in the middle of page text. */
const OPEN_QUOTE = /(?:["`\u201c]|(?<!\w)').*$/gm;
/** Our own scripts keep their address: a stack needs it. */
const ADDRESS =
	/\b(?!https?:\/\/[^\s/]+\/_next\/)[a-z][a-z\d+.-]*:\/\/[^\s)]+/gi;
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
/** Folders can have spaces in their names, so a path runs to the end of its line. */
const WINDOWS_PATH = /(?:\b[a-z]:[\\/]|\\\\)[^\n]*/gi;
const UNIX_PATH =
	/(?<![\w.])(?:~|\/(?:Applications|Users|Volumes|data|home|media|mnt|private|root|storage|tmp|var))\/[^\n]*/g;
/** A file name can have spaces too, so it runs from the last colon. */
const FILE_NAME =
	/[^\n:]*\.(?:avif|bmp|csv|docx?|flac|gif|heic|jpe?g|json|m4a|markdown|md|mov|mp[34]|og[ag]|pdf|png|pptx?|svg|txt|wav|webm|webp|xlsx?|yaml|yml|zip)\b/gi;
const KEY = /(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{32,}(?![\w-])/gi;

export const scrub = (text: string): string => {
	let clean = text.replace(PROPERTY, "($1 [$2])");
	for (const quoted of QUOTED) {
		clean = clean.replace(quoted, "[text]");
	}
	return clean
		.replace(OPEN_QUOTE, "[text]")
		.replace(ADDRESS, "[address]")
		.replace(EMAIL, "[email]")
		.replace(WINDOWS_PATH, "[path]")
		.replace(UNIX_PATH, "[path]")
		.replace(FILE_NAME, "[file]")
		.replace(KEY, "[key]")
		.replace(KEPT_PROPERTY, "($1 '$2')");
};

const MAX_FRAMES = 20;
const FRAME = /(\/_next\/[^\s()?#]+)(?:[?#][^\s:()]*)?:(\d+):(\d+)/;
const CHROME_NAME = /^\s*at (?:async )?(?:new )?([\w$.<>]+) \(/;
const FIREFOX_NAME = /^([\w$.<>/]+)@/;

/**
 * The frames of a stack that are in our own scripts, as `name (/_next/...:1:2)`.
 * The rest is left out: a stack starts with the message, which can hold page text.
 */
export const framesOf = (stack: string): string[] => {
	const frames: string[] = [];
	for (const line of stack.split("\n")) {
		const frame = FRAME.exec(line);
		if (frame) {
			const name =
				CHROME_NAME.exec(line)?.[1] ?? FIREFOX_NAME.exec(line)?.[1] ?? "?";
			frames.push(`${name} (${frame[1]}:${frame[2]}:${frame[3]})`);
		}
		if (frames.length === MAX_FRAMES) {
			break;
		}
	}
	return frames;
};
