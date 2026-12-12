const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const EXTENSION = /\.([a-z0-9]+)$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MARKDOWN_EXTENSION = /\.md$/i;
const QUERY_OR_HASH = /[?#]/;
const OPEN_PAREN = /\(/g;
const CLOSE_PAREN = /\)/g;

const IMAGE_EXTENSIONS = new Set([
	"avif",
	"bmp",
	"gif",
	"jpeg",
	"jpg",
	"png",
	"svg",
	"webp",
]);
const VIDEO_EXTENSIONS = new Set(["mkv", "mov", "mp4", "ogv", "webm"]);
const AUDIO_EXTENSIONS = new Set(["flac", "m4a", "mp3", "oga", "ogg", "wav"]);

export type MediaKind = "image" | "video" | "audio" | "file" | "note";

/** True for `https:`, `mailto:` and other URLs with a scheme or a host. */
export const isExternalUrl = (url: string): boolean =>
	SCHEME.test(url) || url.startsWith("//");

export const extensionOf = (path: string): string =>
	EXTENSION.exec(path.split(QUERY_OR_HASH)[0] ?? "")?.[1]?.toLowerCase() ?? "";

/** What an embed or link target points at, from its extension. */
export const mediaKind = (path: string): MediaKind => {
	const extension = extensionOf(path);
	if (extension === "" || extension === "md") {
		return "note";
	}
	if (IMAGE_EXTENSIONS.has(extension)) {
		return "image";
	}
	if (VIDEO_EXTENSIONS.has(extension)) {
		return "video";
	}
	if (AUDIO_EXTENSIONS.has(extension)) {
		return "audio";
	}
	return "file";
};

export const isIsoDay = (value: string): boolean => ISO_DAY.test(value);

const safeDecode = (value: string): string => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

/** `My%20Page.md` becomes `My Page.md`; external URLs stay as written. */
export const decodeLocalPath = (url: string): string =>
	isExternalUrl(url)
		? url
		: url
				.split("/")
				.map((part) => safeDecode(part))
				.join("/");

/** Encodes each path segment so the link works in any Markdown editor. */
export const encodeLocalPath = (path: string): string =>
	isExternalUrl(path)
		? path
		: path
				.split("/")
				.map((part) =>
					encodeURIComponent(part)
						.replace(OPEN_PAREN, "%28")
						.replace(CLOSE_PAREN, "%29")
				)
				.join("/");

/** A Markdown link to a note: relative, no scheme, ending in `.md`. */
export const isNoteLink = (url: string): boolean =>
	!isExternalUrl(url) &&
	MARKDOWN_EXTENSION.test(url.split("#")[0] ?? "") &&
	!url.startsWith("#");

/** `Folder/My Page.md#Intro` gives the page title, `My Page`, and the heading. */
export const noteLinkTarget = (
	url: string
): { heading?: string; target: string } => {
	const decoded = decodeLocalPath(url);
	const hashAt = decoded.indexOf("#");
	const path = hashAt === -1 ? decoded : decoded.slice(0, hashAt);
	const heading = hashAt === -1 ? undefined : decoded.slice(hashAt + 1);
	const name = path.split("/").pop() ?? path;
	const target = name.replace(MARKDOWN_EXTENSION, "");
	return heading ? { heading, target } : { target };
};
