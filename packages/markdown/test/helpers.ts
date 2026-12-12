import { expect } from "bun:test";
import type { Block, ContentNode, PageValue } from "@ground/core/model/content";
import {
	markdownToValue,
	type ReadOptions,
	valueToMarkdown,
	type WriteOptions,
} from "../src/markdown";

export const t = (text: string, marks: Record<string, true> = {}) => ({
	...marks,
	text,
});

export const empty = () => ({ text: "" });

export const p = (
	children: ContentNode[] | string,
	attrs: Record<string, unknown> = {}
): Block => ({
	...attrs,
	children: typeof children === "string" ? [t(children)] : children,
	type: "p",
});

/** A void block (image, divider, equation...) with its one empty leaf. */
export const voidBlock = (
	type: string,
	attrs: Record<string, unknown>
): Block => ({
	...attrs,
	children: [empty()],
	type,
});

/** Asserts Markdown and a value map to each other in both directions. */
export const expectPair = (
	value: PageValue,
	markdown: string,
	options: ReadOptions & WriteOptions = {}
): void => {
	expect(valueToMarkdown(value, options)).toBe(markdown);
	expect(markdownToValue(markdown, options)).toEqual(value);
};

/**
 * Asserts canonical Markdown survives read then write unchanged, and that
 * the value it reads as survives write then read. Returns that value.
 */
export const expectRoundTrip = (
	markdown: string,
	options: ReadOptions & WriteOptions = {}
): PageValue => {
	const value = markdownToValue(markdown, options);
	const written = valueToMarkdown(value, options);
	expect(written).toBe(markdown);
	expect(markdownToValue(written, options)).toEqual(value);
	return value;
};
