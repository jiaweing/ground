import type {
	JsonValue,
	NoteMeta,
	Props,
} from "@ground/core/files/front-matter";
import { jsonEqual } from "@ground/core/files/front-matter-write";
import { mergeText } from "@ground/core/text/merge";
import { markdownToValue, valueToMarkdown } from "./markdown";
import { readPageFile, writePageFile } from "./page-file";

/** The changed one of two values; mine when both changed. */
const pick = <T>(base: T, mine: T, theirs: T): T =>
	jsonEqual(mine, base) ? theirs : mine;

const mergeMeta = (
	base: NoteMeta,
	mine: NoteMeta,
	theirs: NoteMeta
): NoteMeta => ({
	cover: pick(base.cover, mine.cover, theirs.cover),
	created: pick(base.created, mine.created, theirs.created),
	database: pick(base.database, mine.database, theirs.database),
	favorite: pick(base.favorite, mine.favorite, theirs.favorite),
	icon: pick(base.icon, mine.icon, theirs.icon),
	id: pick(base.id, mine.id, theirs.id),
	order: pick(base.order, mine.order, theirs.order),
	template: pick(base.template, mine.template, theirs.template),
	title: pick(base.title, mine.title, theirs.title),
});

const mergeProps = (base: Props, mine: Props, theirs: Props): Props => {
	const merged: Props = {};
	for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
		const value = pick<JsonValue | undefined>(
			base[key],
			mine[key],
			theirs[key]
		);
		if (value !== undefined) {
			merged[key] = value;
		}
	}
	return merged;
};

/**
 * A page's file with the changes of two sides that both started from `base`:
 * what was typed here, and what another device or app wrote to the file in the
 * meantime. No text of either side is lost; for an icon, a cover or a property
 * that both changed, this side's stays.
 */
export const mergePages = (
	base: string,
	mine: string,
	theirs: string
): string => {
	if (mine === theirs || theirs === base) {
		return mine;
	}
	if (mine === base) {
		return theirs;
	}
	const from = readPageFile(base);
	const left = readPageFile(mine);
	const right = readPageFile(theirs);
	if ([from, left, right].some(({ frontMatter }) => !frontMatter.valid)) {
		return mergeText(base, mine, theirs);
	}
	// All three as Ground writes them, so only real changes differ.
	const body = mergeText(
		valueToMarkdown(from.value),
		valueToMarkdown(left.value),
		valueToMarkdown(right.value)
	);
	return writePageFile(
		{
			meta: mergeMeta(
				from.frontMatter.meta,
				left.frontMatter.meta,
				right.frontMatter.meta
			),
			props: mergeProps(
				from.frontMatter.props,
				left.frontMatter.props,
				right.frontMatter.props
			),
			value: markdownToValue(body),
		},
		{ previous: right }
	);
};
