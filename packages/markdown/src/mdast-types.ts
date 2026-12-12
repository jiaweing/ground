import type {
	BlockContent,
	DefinitionContent,
	Node,
	Parent,
	PhrasingContent,
} from "mdast";

/** `[[target#heading|alias]]`, or `![[target|alias]]` when `embed` is set. */
export interface WikiLink extends Node {
	alias?: string;
	embed: boolean;
	heading?: string;
	target: string;
	type: "wikiLink";
}

/** Marks Markdown has no own syntax for, written as `==text==` or an HTML tag pair. */
export type SpanMark =
	| "highlight"
	| "kbd"
	| "subscript"
	| "superscript"
	| "underline";

/** `==text==`, `<u>text</u>`, `<sub>`, `<sup>` or `<kbd>` around phrasing. */
export interface MarkSpan extends Parent {
	children: PhrasingContent[];
	mark: SpanMark;
	type: "markSpan";
}

/** `#tag`, written without escaping the `#`. */
export interface Tag extends Node {
	type: "tag";
	value: string;
}

/** `> [!variant]- title` followed by block content. */
export interface Callout extends Parent {
	children: (BlockContent | DefinitionContent)[];
	fold: "" | "+" | "-";
	title: PhrasingContent[];
	/** The title as written on the first line, set by the reader. */
	titleSource?: string;
	type: "callout";
	variant: string;
}

declare module "mdast" {
	interface PhrasingContentMap {
		markSpan: MarkSpan;
		tag: Tag;
		wikiLink: WikiLink;
	}
	interface BlockContentMap {
		callout: Callout;
	}
	interface RootContentMap {
		callout: Callout;
		markSpan: MarkSpan;
		tag: Tag;
		wikiLink: WikiLink;
	}
	interface Data {
		/** Extra blank lines before this flow node, one per empty paragraph. */
		groundBlankLines?: number;
		/** The block's text holds a single `$`, which needs no escape. */
		groundLoneDollar?: boolean;
	}
}

declare module "mdast-util-to-markdown" {
	interface ConstructNameMap {
		callout: "callout";
		markSpan: "markSpan";
		wikiLink: "wikiLink";
	}
}
