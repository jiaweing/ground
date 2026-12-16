import {
	type FrontMatter,
	joinFrontMatter,
	type NoteMeta,
	type Props,
	parseFrontMatter,
	tagsOf,
} from "@ground/core/files/front-matter";
import { writeFrontMatter } from "@ground/core/files/front-matter-write";
import { titleFromFile, titleKeyFor } from "@ground/core/files/names";
import { splitFrontMatter } from "@ground/core/files/note-text";
import type { PageValue } from "@ground/core/model/content";
import {
	markdownToValue,
	type ReadOptions,
	valueToMarkdown,
	type WriteOptions,
} from "./markdown";
import { inlineTags } from "./tags";

/**
 * A whole note file: front matter (per docs/format.md) and the Markdown
 * body. Reading keeps what writing needs to give the file back unchanged:
 * the YAML as written, the line ending and a byte order mark.
 */

export type LineEnding = "\n" | "\r\n";

export interface PageFile {
	/** A blank line stood between the front matter and the body. */
	blankAfterFrontMatter: boolean;
	/** The file started with a UTF-8 byte order mark. */
	bom: boolean;
	frontMatter: FrontMatter;
	lineEnding: LineEnding;
	/** Tags from the `tags` property, then `#tags` in the body, without `#`. */
	tags: string[];
	/** The page title, from the file name and `title:` (null when no stem was given). */
	title: string | null;
	value: PageValue;
}

export interface ReadPageOptions extends ReadOptions {
	/** The file name without `.md`, which the title comes from. */
	stem?: string;
}

export interface PageFileContent {
	meta: NoteMeta;
	/** Properties: every front matter key that is not a Ground key. */
	props: Props;
	value: PageValue;
}

export interface WritePageOptions extends WriteOptions {
	/** The file as last read; its YAML is edited in place and its line ending kept. */
	previous?: PageFile | null;
}

const BOM = "﻿";
const CRLF = /\r\n?/g;
const LF = /\n/g;

/** Reads a note file: front matter, title, tags and the body as a Plate value. */
export const readPageFile = (
	text: string,
	options: ReadPageOptions = {}
): PageFile => {
	const bom = text.startsWith(BOM);
	const unmarked = bom ? text.slice(BOM.length) : text;
	const lineEnding: LineEnding = unmarked.includes("\r\n") ? "\r\n" : "\n";
	const { body, yaml } = splitFrontMatter(unmarked.replace(CRLF, "\n"));
	const frontMatter = parseFrontMatter(yaml);
	// The blank line after front matter separates it from the body; it is not an empty paragraph.
	const blankAfterFrontMatter = yaml !== null && body.startsWith("\n");
	const value = markdownToValue(
		blankAfterFrontMatter ? body.slice(1) : body,
		options
	);
	const tags = [...tagsOf(frontMatter.props)];
	for (const tag of inlineTags(value)) {
		if (!tags.includes(tag)) {
			tags.push(tag);
		}
	}
	return {
		blankAfterFrontMatter,
		bom,
		frontMatter,
		lineEnding,
		tags,
		title:
			options.stem === undefined
				? null
				: titleFromFile(options.stem, frontMatter.meta.title),
		value,
	};
};

/** Note meta with `title:` set only when the file name cannot hold the title. */
export const metaWithTitle = (
	meta: NoteMeta,
	title: string,
	stem: string
): NoteMeta => ({ ...meta, title: titleKeyFor(title, stem) });

/** Writes a note file. With `previous`, unchanged front matter keys keep their text. */
export const writePageFile = (
	content: PageFileContent,
	options: WritePageOptions = {}
): string => {
	const previous = options.previous ?? null;
	const yaml = writeFrontMatter(
		previous?.frontMatter ?? null,
		content.meta,
		content.props
	);
	const body = valueToMarkdown(content.value, options);
	const text = joinFrontMatter(
		yaml,
		yaml !== null && previous?.blankAfterFrontMatter ? `\n${body}` : body
	);
	const lined =
		previous?.lineEnding === "\r\n" ? text.replace(LF, "\r\n") : text;
	return previous?.bom ? `${BOM}${lined}` : lined;
};
