/**
 * The files beside the notes that Ground opens: PDFs, Office files, pictures,
 * video, audio and plain text (docs/format.md, Other files). The page tree
 * shows these and leaves every other file out.
 */

export type FileKind =
	| "audio"
	| "document"
	| "image"
	/** A document Ground lists and hands to another app, like an old `.doc`. */
	| "other"
	| "pdf"
	| "sheet"
	| "slides"
	| "text"
	| "video";

const EXTENSIONS: Record<FileKind, readonly string[]> = {
	audio: ["flac", "m4a", "mp3", "oga", "ogg", "wav"],
	document: ["docx"],
	image: ["avif", "bmp", "gif", "jpeg", "jpg", "png", "svg", "webp"],
	other: ["doc", "odp", "odt", "ppt", "rtf"],
	pdf: ["pdf"],
	sheet: ["csv", "ods", "tsv", "xls", "xlsm", "xlsx"],
	slides: ["pptx"],
	text: ["txt"],
	video: ["m4v", "mkv", "mov", "mp4", "ogv", "webm"],
};

const KINDS = new Map<string, FileKind>(
	Object.entries(EXTENSIONS).flatMap(([kind, extensions]) =>
		extensions.map((extension) => [extension, kind as FileKind] as const)
	)
);

/** The extensions of every file the page tree shows, without the dot. */
export const FILE_EXTENSIONS: readonly string[] = [...KINDS.keys()];

/** What opens a file, from its name; null when Ground has nothing for it. */
export const fileKindOf = (path: string): FileKind | null => {
	const name = path.slice(path.lastIndexOf("/") + 1);
	const dot = name.lastIndexOf(".");
	return dot === -1
		? null
		: (KINDS.get(name.slice(dot + 1).toLowerCase()) ?? null);
};

const TYPES: Record<string, string> = {
	avif: "image/avif",
	bmp: "image/bmp",
	csv: "text/csv",
	doc: "application/msword",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	flac: "audio/flac",
	gif: "image/gif",
	jpeg: "image/jpeg",
	jpg: "image/jpeg",
	m4a: "audio/mp4",
	m4v: "video/mp4",
	mkv: "video/x-matroska",
	mov: "video/quicktime",
	mp3: "audio/mpeg",
	mp4: "video/mp4",
	odp: "application/vnd.oasis.opendocument.presentation",
	ods: "application/vnd.oasis.opendocument.spreadsheet",
	odt: "application/vnd.oasis.opendocument.text",
	oga: "audio/ogg",
	ogg: "audio/ogg",
	ogv: "video/ogg",
	pdf: "application/pdf",
	png: "image/png",
	ppt: "application/vnd.ms-powerpoint",
	pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	rtf: "application/rtf",
	svg: "image/svg+xml",
	tsv: "text/tab-separated-values",
	txt: "text/plain",
	wav: "audio/wav",
	webm: "video/webm",
	webp: "image/webp",
	xls: "application/vnd.ms-excel",
	xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** The media type of a file Ground opens, from its name; "" for any other. */
export const fileTypeOf = (path: string): string =>
	TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "";
