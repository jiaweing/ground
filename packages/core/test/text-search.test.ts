import { describe, expect, test } from "bun:test";
import { plainLines, type SearchDoc, searchDocs } from "../src/text/search";

describe("plainLines", () => {
	test("drops front matter, fences, rules and block markers", () => {
		const file = [
			"---",
			"icon: 👋",
			"---",
			"",
			"# Launch plan",
			"",
			"- [ ] Ship the **slash** menu",
			"1. First `step`",
			"> [!note] 💡",
			"> Callout text",
			"",
			"---",
			"",
			"```ts",
			"const a = 1;",
			"```",
			"| Name | Owner |",
			"| --- | --- |",
			"| Sync | [[Ana]] |",
			"See [the docs](https://example.com) and ![a chart](chart.png)",
		].join("\n");
		expect(plainLines(file)).toEqual([
			"Launch plan",
			"Ship the slash menu",
			"First step",
			"Callout text",
			"const a = 1;",
			"Name Owner",
			"Sync Ana",
			"See the docs and a chart",
		]);
	});

	test("keeps the label of a wiki link with an alias", () => {
		expect(plainLines("Ask [[People/Ana|Ana]] first")).toEqual([
			"Ask Ana first",
		]);
	});

	test("drops a tag split by another tag", () => {
		expect(plainLines("a <<b>i>bold<</b>/i> word")).toEqual(["a bold word"]);
	});
});

const doc = (
	title: string,
	lines: string[] = [],
	parents: string[] = []
): SearchDoc => ({
	lines,
	parents,
	path: `${[...parents, title].join("/")}.md`,
	title,
});

describe("searchDocs", () => {
	const docs = [
		doc("Roadmap"),
		doc("Sync", ["Pair two devices with a short code."], ["Roadmap"]),
		doc("Road trip packing list"),
		doc("Meeting notes", ["We moved the roadmap review to Friday."]),
		doc("Café ideas", [
			"A long line that goes on and on before the word espresso shows up near the very end of it all.",
		]),
	];

	test("an empty query finds nothing", () => {
		expect(searchDocs(docs, "  ")).toEqual({ content: [], pages: [] });
	});

	test("titles rank exact, then prefix, then word start", () => {
		const { pages } = searchDocs(docs, "road");
		expect(pages.map((page) => page.title)).toEqual([
			"Roadmap",
			"Road trip packing list",
		]);
		expect(searchDocs(docs, "roadmap").pages[0]?.title).toBe("Roadmap");
	});

	test("every word of the query must be in the title, in any order", () => {
		expect(
			searchDocs(docs, "list road").pages.map((page) => page.title)
		).toEqual(["Road trip packing list"]);
	});

	test("content hits carry the matched text with its case and a little context", () => {
		const { content } = searchDocs(docs, "SHORT code");
		expect(content).toHaveLength(1);
		expect(content[0]).toMatchObject({
			after: ".",
			before: "Pair two devices with a ",
			match: "short code",
			parents: ["Roadmap"],
			title: "Sync",
		});
	});

	test("a page found by title is not repeated under content", () => {
		const result = searchDocs(docs, "roadmap");
		expect(result.pages.map((page) => page.title)).toEqual(["Roadmap"]);
		expect(result.content.map((hit) => hit.title)).toEqual(["Meeting notes"]);
	});

	test("accents fold both ways and long lines are cut around the match", () => {
		expect(searchDocs(docs, "cafe").pages[0]?.title).toBe("Café ideas");
		const [hit] = searchDocs(docs, "espresso").content;
		expect(hit?.match).toBe("espresso");
		expect(hit?.before.startsWith("…")).toBe(true);
		expect(hit?.before.length).toBeLessThanOrEqual(33);
		expect(hit?.after.endsWith("…")).toBe(false);
	});

	test("snippets start and end on whole words", () => {
		const line = `${"wordy ".repeat(12)}target ${"trailing ".repeat(16)}`;
		const [hit] = searchDocs([doc("Long", [line])], "target").content;
		expect(hit?.before.startsWith("…w")).toBe(true);
		expect(hit?.before.endsWith(" ")).toBe(true);
		expect(hit?.after.endsWith("g…")).toBe(true);
	});

	test("limits each section", () => {
		const many = Array.from({ length: 30 }, (_, i) =>
			doc(`Note ${i}`, ["shared words"])
		);
		const result = searchDocs(many, "note", 5);
		expect(result.pages).toHaveLength(5);
		expect(searchDocs(many, "shared", 5).content).toHaveLength(5);
	});
});
