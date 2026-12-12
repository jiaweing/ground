import {
	type ContentNode,
	isTextLeaf,
	type PageValue,
} from "@ground/core/model/content";
import { isRawLeaf } from "./nodes";

/** `#tag` after a space or at the start of text; group 2 is the name. */
export const TAG =
	/(^|\s)#([\p{L}\p{N}/-](?:[\p{L}\p{N}_/-]*[\p{L}\p{N}/-])?)/gu;

const DIGITS = /^\d+$/;

/** Obsidian tags need a character other than a digit: `#2026` is text. */
export const isTagName = (name: string): boolean => !DIGITS.test(name);

const visit = (node: ContentNode, found: string[]): void => {
	if (!isTextLeaf(node)) {
		for (const child of node.children) {
			visit(child, found);
		}
		return;
	}
	if (isRawLeaf(node) || node.code === true) {
		return;
	}
	for (const match of node.text.matchAll(TAG)) {
		const name = match[2] ?? "";
		if (isTagName(name) && !found.includes(name)) {
			found.push(name);
		}
	}
};

/** The `#tags` written in a page body, in order of first use, without `#`. */
export const inlineTags = (value: PageValue): string[] => {
	const found: string[] = [];
	for (const block of value) {
		visit(block, found);
	}
	return found;
};
