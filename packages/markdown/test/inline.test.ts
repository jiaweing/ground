import { describe, expect, test } from "bun:test";
import { markdownToValue, valueToMarkdown } from "../src/markdown";
import { inlineTags } from "../src/tags";
import { empty, expectPair, expectRoundTrip, p, t, voidBlock } from "./helpers";

const mention = (attrs: Record<string, unknown>) => ({
	...attrs,
	children: [empty()],
	type: "mention",
});

describe("page mentions", () => {
	test("wikilinks", () => {
		expectPair(
			[p([t("See "), mention({ value: "Other page" }), t(".")])],
			"See [[Other page]].\n"
		);
	});

	test("wikilinks with heading and alias", () => {
		expectPair(
			[
				p([
					empty(),
					mention({
						alias: "the intro",
						heading: "Intro",
						value: "Other page",
					}),
					empty(),
				]),
			],
			"[[Other page#Intro|the intro]]\n"
		);
	});

	test("Markdown links to notes are read as mentions", () => {
		const value = markdownToValue(
			"[Other page](Folder/Other%20page.md#Intro)\n"
		);
		expect(value).toEqual([
			p([
				empty(),
				mention({
					heading: "Intro",
					url: "Folder/Other%20page.md#Intro",
					value: "Other page",
				}),
				empty(),
			]),
		]);
		expect(valueToMarkdown(value)).toBe(
			"[Other page](Folder/Other%20page.md#Intro)\n"
		);
	});

	test("the Markdown link style writes links", () => {
		const value = [p([t("See "), mention({ value: "Other page" }), t(".")])];
		const markdown = valueToMarkdown(value, { linkStyle: "markdown" });
		expect(markdown).toBe("See [Other page](Other%20page.md).\n");
		expect(markdownToValue(markdown)).toEqual([
			p([
				t("See "),
				mention({ url: "Other%20page.md", value: "Other page" }),
				t("."),
			]),
		]);
	});

	test("web links", () => {
		expectPair(
			[
				p([
					empty(),
					{ children: [t("a site")], type: "a", url: "https://example.com" },
					empty(),
				]),
			],
			"[a site](https://example.com)\n"
		);
	});
});

describe("subpage blocks", () => {
	const isChildPage = (title: string) => title === "Child";

	test("a lone wikilink to a child page", () => {
		expectPair([voidBlock("page", { value: "Child" })], "[[Child]]\n", {
			isChildPage,
		});
		expect(markdownToValue("[[Other]]\n", { isChildPage })[0]?.type).toBe("p");
	});

	test("a lone Markdown link to a child page", () => {
		expectPair(
			[voidBlock("page", { url: "Parent/Child.md", value: "Child" })],
			"[Child](Parent/Child.md)\n",
			{ isChildPage }
		);
	});

	test("the Markdown link style writes subpages as links", () => {
		expect(
			valueToMarkdown([voidBlock("page", { value: "Child" })], {
				linkStyle: "markdown",
			})
		).toBe("[Child](Child.md)\n");
	});
});

describe("dates and tags", () => {
	test("ISO days are date elements", () => {
		const value = expectRoundTrip("Due 2026-12-10, not 2026-13-40.\n");
		expect(value).toEqual([
			p([
				t("Due "),
				{ children: [empty()], date: "2026-12-10", type: "date" },
				t(", not 2026-13-40."),
			]),
		]);
	});

	test("tags are written without escapes and collected", () => {
		const value = expectRoundTrip(
			"Plan #work and #q4/plan, not #2026 or a#b.\n"
		);
		expect(inlineTags(value)).toEqual(["work", "q4/plan"]);
	});

	test("tags in code are not tags", () => {
		const value = markdownToValue("`#nope` and #yes\n");
		expect(inlineTags(value)).toEqual(["yes"]);
	});
});

describe("raw Markdown", () => {
	test("HTML, footnotes and comments are kept verbatim", () => {
		expectRoundTrip("<div>Block</div>\n\nNote[^1].\n\n[^1]: The note.\n");
		expectRoundTrip("<!-- comment -->\n");
	});
});
