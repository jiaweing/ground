import { describe, expect, test } from "bun:test";
import {
	fromNotion,
	isNotionExport,
	type NotionSource,
	parseCsv,
	topNameOf,
} from "../src/files/notion";

const P = "0123456789abcdef0123456789abcdef";
const T = "fedcba9876543210fedcba9876543210";
const R1 = "11111111111111111111111111111111";
const R2 = "22222222222222222222222222222222";
const Q = "33333333333333333333333333333333";

/** A small Notion "Markdown & CSV" export: a page with a subpage, an image, a database with two rows. */
const EXPORT: NotionSource[] = [
	{
		path: `Projects ${P}.md`,
		text: [
			"# Projects",
			"",
			"<aside>",
			"💡 Start here.",
			"</aside>",
			"",
			`See [Tasks](Projects%20${P}/Tasks%20${T}.csv) and [Launch](Projects%20${P}/Launch%20plan%20${Q}.md#Goals).`,
			"",
			`![diagram](Projects%20${P}/diagram.png)`,
			"",
			`Also [the old link](https://www.notion.so/Launch-plan-${Q}?pvs=4) and [Notion](https://notion.so).`,
		].join("\n"),
	},
	{ path: `Projects ${P}/diagram.png` },
	{
		path: `Projects ${P}/Launch plan ${Q}.md`,
		text: `# Launch plan\n\n## Goals\n\nBack to [Projects](../Projects%20${P}.md).\n`,
	},
	{
		path: `Projects ${P}/Tasks ${T}.csv`,
		text: 'Name,Status,Notes\nWrite docs,Done,\nShip,In progress,"Has a, comma"\n',
	},
	{
		path: `Projects ${P}/Tasks ${T}_all.csv`,
		text: '﻿Name,Status,Notes\nWrite docs,Done,""\nShip,In progress,"Has a, comma | pipe"\n',
	},
	{
		path: `Projects ${P}/Tasks ${T}/Write docs ${R1}.md`,
		text: "# Write docs\n\nStatus: Done\nNotes: \n\nThe body.\n",
	},
	{
		path: `Projects ${P}/Tasks ${T}/Ship ${R2}.md`,
		text: "# Ship\n\nStatus: In progress\nCreated: December 10, 2026\n",
	},
];

const byPath = (path: string) => {
	const file = fromNotion(EXPORT).files.find((item) => item.path === path);
	if (!file) {
		throw new Error(`missing ${path}`);
	}
	return file;
};

describe("isNotionExport", () => {
	test("pages named with a Notion id", () => {
		expect(isNotionExport(EXPORT.map((item) => item.path))).toBe(true);
	});

	test("a plain Markdown folder is not one", () => {
		expect(isNotionExport(["Plan.md", "Plan/Goals.md", "a.png"])).toBe(false);
	});
});

describe("fromNotion", () => {
	test("ids go from every name and the nesting stays", () => {
		const result = fromNotion(EXPORT);
		expect(result.files.map((file) => file.path)).toEqual([
			"Projects.md",
			"Projects/Launch plan.md",
			"Projects/Tasks.md",
			"Projects/Tasks/Ship.md",
			"Projects/Tasks/Write docs.md",
			"Projects/diagram.png",
		]);
		expect(result.pages).toBe(5);
		expect(result.databases).toEqual(["Projects/Tasks.md"]);
		expect(result.top).toEqual(["Projects"]);
	});

	test("an attachment is copied as it is", () => {
		expect(byPath("Projects/diagram.png")).toEqual({
			from: `Projects ${P}/diagram.png`,
			path: "Projects/diagram.png",
		});
	});

	test("the title line goes, links point at the new names, callouts convert", () => {
		expect(byPath("Projects.md").text).toBe(
			[
				"> [!note]",
				"> Start here.",
				"",
				"See [Tasks](Projects/Tasks.md) and [Launch](Projects/Launch%20plan.md#Goals).",
				"",
				"![diagram](Projects/diagram.png)",
				"",
				"Also [the old link](Projects/Launch%20plan.md) and [Notion](https://notion.so).",
				"",
			].join("\n")
		);
		expect(byPath("Projects/Launch plan.md").text).toBe(
			"## Goals\n\nBack to [Projects](../Projects.md).\n"
		);
	});

	test("a database becomes a page with its rows as a table, from the _all CSV", () => {
		expect(byPath("Projects/Tasks.md").text).toBe(
			[
				"| Name | Status | Notes |",
				"| --- | --- | --- |",
				"| [Write docs](Tasks/Write%20docs.md) | Done |  |",
				"| [Ship](Tasks/Ship.md) | In progress | Has a, comma \\| pipe |",
				"",
			].join("\n")
		);
	});

	test("a row's properties move into front matter, reserved names get a prefix", () => {
		expect(byPath("Projects/Tasks/Write docs.md").text).toBe(
			'---\nStatus: "Done"\nNotes: ""\n---\nThe body.\n'
		);
		expect(byPath("Projects/Tasks/Ship.md").text).toBe(
			'---\nStatus: "In progress"\nNotion Created: "December 10, 2026"\n---\n'
		);
	});

	test("the page's own title names the file; one a file name cannot hold goes to front matter", () => {
		const result = fromNotion([
			{ path: `Q3 What next ${P}.md`, text: "# Q3: What next?\n\nBody\n" },
			{ path: `Q3 What next ${P}/Child ${Q}.md`, text: "# Child\n" },
		]);
		expect(result.files).toEqual([
			{
				from: "Q3 What next.md",
				path: "Q3 What next.md",
				text: '---\ntitle: "Q3: What next?"\n---\nBody\n',
			},
			{
				from: "Q3 What next/Child.md",
				path: "Q3 What next/Child.md",
				text: "",
			},
		]);
	});

	test("two pages with one title get a number, file and folder alike", () => {
		const result = fromNotion([
			{ path: `Notes ${P}.md`, text: "# Notes\n\nA\n" },
			{ path: `Notes ${Q}.md`, text: "# Notes\n\nB\n" },
			{ path: `Notes ${Q}/Sub ${R1}.md`, text: "# Sub\n\nC\n" },
		]);
		expect(result.files.map((file) => [file.path, file.text])).toEqual([
			["Notes 1.md", "B\n"],
			["Notes 1/Sub.md", "C\n"],
			["Notes.md", "A\n"],
		]);
	});
});

describe("parseCsv", () => {
	test("quotes, doubled quotes, commas and newlines inside a field", () => {
		expect(parseCsv('a,b\n"x, y","say ""hi""\nthere"\n')).toEqual([
			["a", "b"],
			["x, y", 'say "hi"\nthere'],
		]);
	});
});

describe("topNameOf", () => {
	test("a page's stem or its folder", () => {
		expect(topNameOf("Projects.md")).toBe("Projects");
		expect(topNameOf("Projects/Tasks.md")).toBe("Projects");
		expect(topNameOf("photo.png")).toBe("photo.png");
	});
});
