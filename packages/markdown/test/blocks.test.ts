import { describe, expect, test } from "bun:test";
import { markdownToValue, valueToMarkdown } from "../src/markdown";
import { empty, expectPair, expectRoundTrip, p, t, voidBlock } from "./helpers";

describe("text blocks", () => {
	test("headings", () => {
		expectPair(
			[
				{ children: [t("One")], type: "h1" },
				{ children: [t("Three")], type: "h3" },
				{ children: [t("Six")], type: "h6" },
			],
			"# One\n\n### Three\n\n###### Six\n"
		);
	});

	test("paragraphs with marks", () => {
		expectPair(
			[
				p([
					t("a "),
					t("bold", { bold: true }),
					t(" "),
					t("italic", { italic: true }),
					t(" "),
					t("code", { code: true }),
					t(" "),
					t("gone", { strikethrough: true }),
				]),
			],
			"a **bold** *italic* `code` ~~gone~~\n"
		);
	});

	test("marks without Markdown syntax", () => {
		expectRoundTrip(
			"==marked== <u>under</u> <sub>low</sub> <sup>high</sup> <kbd>K</kbd>\n"
		);
	});

	test("escapes Markdown characters in text", () => {
		expectPair([p("1 * 2 = [x] and a_b")], "1 \\* 2 = \\[x] and a_b\n");
	});
});

describe("lists", () => {
	test("bulleted and nested", () => {
		expectPair(
			[
				p("a", { indent: 1, listStyleType: "disc" }),
				p("b", { indent: 2, listStyleType: "disc" }),
				p("c", { indent: 3, listStyleType: "disc" }),
				p("d", { indent: 1, listStyleType: "disc" }),
			],
			"- a\n  - b\n    - c\n- d\n"
		);
	});

	test("numbered", () => {
		expectPair(
			[
				p("one", { indent: 1, listStyleType: "decimal" }),
				p("two", { indent: 1, listStart: 2, listStyleType: "decimal" }),
				p("three", { indent: 1, listStart: 3, listStyleType: "decimal" }),
			],
			"1. one\n2. two\n3. three\n"
		);
	});

	test("numbered from another start", () => {
		expectPair(
			[
				p("five", {
					indent: 1,
					listRestartPolite: 5,
					listStart: 5,
					listStyleType: "decimal",
				}),
				p("six", { indent: 1, listStart: 6, listStyleType: "decimal" }),
			],
			"5. five\n6. six\n"
		);
	});

	test("a restarted numbered list switches delimiter", () => {
		expectRoundTrip("1. a\n2. b\n\n1) c\n2) d\n");
		const value = markdownToValue("1. a\n\n1) c\n");
		expect(value[1]).toMatchObject({ listRestart: 1, listStart: 1 });
	});

	test("to-dos", () => {
		expectPair(
			[
				p("open", { checked: false, indent: 1, listStyleType: "todo" }),
				p("done", { checked: true, indent: 1, listStyleType: "todo" }),
				p("sub", { checked: false, indent: 2, listStyleType: "todo" }),
			],
			"- [ ] open\n- [x] done\n  - [ ] sub\n"
		);
	});

	test("empty items and empty to-dos", () => {
		expectPair(
			[
				p([empty()], { checked: false, indent: 1, listStyleType: "todo" }),
				p([empty()], { checked: true, indent: 1, listStyleType: "todo" }),
			],
			"- [ ]\n- [x]\n"
		);
		expectPair([p([empty()], { indent: 1, listStyleType: "disc" })], "-\n");
	});

	test("mixed nesting with blocks inside items", () => {
		expectRoundTrip(
			"- a\n  1. b\n  2. c\n     - [ ] d\n     ```js\n     code();\n     ```\n- e\n"
		);
	});

	test("a heading as a list item", () => {
		expectPair(
			[{ children: [t("Big")], indent: 1, listStyleType: "disc", type: "h2" }],
			"- ## Big\n"
		);
	});
});

describe("toggles, callouts and quotes", () => {
	test("toggle with its content", () => {
		expectPair(
			[
				{ children: [t("More")], type: "toggle" },
				p("Hidden", { indent: 1 }),
				p("Also hidden", { indent: 1 }),
				p("Outside"),
			],
			"> [!note]- More\n> Hidden\n>\n> Also hidden\n\nOutside\n"
		);
	});

	test("open toggle with a type", () => {
		expectPair(
			[
				{
					children: [t("Open")],
					expanded: true,
					type: "toggle",
					variant: "tip",
				},
				p("Shown", { indent: 1 }),
			],
			"> [!tip]+ Open\n> Shown\n"
		);
	});

	test("nested toggles", () => {
		const value = expectRoundTrip(
			"> [!note]- Outer\n>\n> > [!note]- Inner\n> > Deep\n"
		);
		expect(
			markdownToValue("> [!note]- Outer\n> > [!note]- Inner\n> > Deep\n")
		).toEqual(value);
	});

	test("a list after a toggle stays outside it", () => {
		const value = expectRoundTrip("> [!note]- T\n> body\n\n- item\n");
		expect(value).toEqual([
			{ children: [t("T")], type: "toggle" },
			p("body", { indent: 1 }),
			p([empty()]),
			p("item", { indent: 1, listStyleType: "disc" }),
		]);
	});

	test("callout with icon and title", () => {
		expectPair(
			[
				{
					children: [p("Body")],
					icon: "💡",
					title: "Remember",
					type: "callout",
					variant: "tip",
				},
			],
			"> [!tip] 💡 Remember\n> Body\n"
		);
	});

	test("callout holding blocks", () => {
		expectRoundTrip(
			"> [!warning] Careful\n> Text\n>\n> - item\n>\n> ```\n> x\n> ```\n"
		);
	});

	test("callout without title or body", () => {
		expectPair(
			[{ children: [p([empty()])], type: "callout", variant: "note" }],
			"> [!note]\n"
		);
	});

	test("callout in a list item, followed by text", () => {
		expectRoundTrip("- item\n  > [!note] Title\n  > body\n\n  after\n- next\n");
	});

	test("blockquote", () => {
		expectPair(
			[{ children: [p("Quoted"), p("Two")], type: "blockquote" }],
			"> Quoted\n>\n> Two\n"
		);
	});
});

describe("code, math and tables", () => {
	test("code block", () => {
		expectPair(
			[
				{
					children: [
						{ children: [t("const a = 1;")], type: "code_line" },
						{ children: [t("return a;")], type: "code_line" },
					],
					lang: "ts",
					type: "code_block",
				},
			],
			"```ts\nconst a = 1;\nreturn a;\n```\n"
		);
	});

	test("code holding fences", () => {
		expectRoundTrip("````md\n```\ninner\n```\n````\n");
	});

	test("block math", () => {
		expectPair(
			[voidBlock("equation", { texExpression: "E = mc^2" })],
			"$$\nE = mc^2\n$$\n"
		);
	});

	test("inline math and a lone dollar", () => {
		const value = expectRoundTrip("Mass $m$ here\n");
		expect(value[0]?.children[1]).toMatchObject({
			texExpression: "m",
			type: "inline_equation",
		});
		expectRoundTrip("Costs $5 today\n");
	});

	test("table", () => {
		const cell = (type: string, text: string) => ({
			children: [p(text)],
			type,
		});
		expectPair(
			[
				{
					children: [
						{ children: [cell("th", "A"), cell("th", "B")], type: "tr" },
						{ children: [cell("td", "1"), cell("td", "2")], type: "tr" },
					],
					type: "table",
				},
			],
			"| A | B |\n| - | - |\n| 1 | 2 |\n"
		);
	});

	test("table with alignment, pipes and line breaks", () => {
		expectRoundTrip(
			"| Left   |  Right |\n| :----- | -----: |\n| a \\| b | x<br>y |\n"
		);
	});

	test("divider", () => {
		expectPair([p("a"), voidBlock("hr", {}), p("b")], "a\n\n---\n\nb\n");
	});
});

describe("media", () => {
	test("image embed with size", () => {
		expectPair(
			[voidBlock("img", { url: "attachments/photo.png", width: 400 })],
			"![[attachments/photo.png|400]]\n"
		);
	});

	test("image embed with caption", () => {
		expectPair(
			[
				voidBlock("img", {
					caption: [t("A photo")],
					url: "attachments/photo.png",
				}),
			],
			"![[attachments/photo.png|A photo]]\n"
		);
	});

	test("external image", () => {
		expectPair(
			[
				voidBlock("img", {
					caption: [t("Logo")],
					url: "https://example.com/a.png",
				}),
			],
			"![Logo](https://example.com/a.png)\n"
		);
	});

	test("image with caption and size", () => {
		expectPair(
			[
				voidBlock("img", {
					caption: [t("Wide")],
					height: 100,
					url: "attachments/a b.png",
					width: 300,
				}),
			],
			"![Wide|300x100](attachments/a%20b.png)\n"
		);
	});

	test("file, video and audio embeds", () => {
		expectPair(
			[
				voidBlock("file", { url: "attachments/report.pdf" }),
				voidBlock("video", { url: "attachments/clip.mp4" }),
				voidBlock("audio", { url: "attachments/talk.mp3" }),
			],
			"![[attachments/report.pdf]]\n\n![[attachments/clip.mp4]]\n\n![[attachments/talk.mp3]]\n"
		);
	});

	test("note embeds stay as written", () => {
		expectRoundTrip("![[Other page]]\n");
	});
});

describe("blank lines and empty values", () => {
	test("an empty value is an empty file", () => {
		expect(valueToMarkdown([p([empty()])])).toBe("");
		expect(markdownToValue("")).toEqual([p([empty()])]);
	});

	test("empty paragraphs are blank lines", () => {
		expectPair([p("a"), p([empty()]), p([empty()]), p("b")], "a\n\n\n\nb\n");
	});

	test("blank lines at the start and end", () => {
		expectPair([p([empty()]), p("a"), p([empty()])], "\na\n\n");
	});

	test("only blank lines", () => {
		expectPair([p([empty()]), p([empty()]), p([empty()])], "\n\n\n");
	});
});
