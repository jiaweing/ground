import { describe, expect, test } from "bun:test";
import {
	cleanPath,
	exportPaths,
	isJunkPath,
	linkedPaths,
	planImport,
	withoutTitleHeading,
} from "../src/files/transfer";

const FILES = [
	".ground/cache.db",
	".trash/Old.md",
	"Plan.md",
	"Plan/Goals.md",
	"Plan/Goals/Q1.md",
	"Plan/diagram.png",
	"Notes.md",
	"attachments/photo.png",
	"attachments/other.pdf",
];

describe("exportPaths", () => {
	test("whole workspace: every page, files when asked, never metadata", () => {
		expect(exportPaths(FILES, { kind: "workspace" }, true)).toEqual([
			"Notes.md",
			"Plan.md",
			"Plan/Goals.md",
			"Plan/Goals/Q1.md",
			"Plan/diagram.png",
			"attachments/other.pdf",
			"attachments/photo.png",
		]);
		expect(exportPaths(FILES, { kind: "workspace" }, false)).toEqual([
			"Notes.md",
			"Plan.md",
			"Plan/Goals.md",
			"Plan/Goals/Q1.md",
		]);
	});

	test("one page: the page and the files it links", () => {
		const linked = new Set(["attachments/photo.png"]);
		expect(
			exportPaths(
				FILES,
				{ kind: "page", path: "Plan.md", subpages: false },
				true,
				linked
			)
		).toEqual(["Plan.md", "attachments/photo.png"]);
		expect(
			exportPaths(
				FILES,
				{ kind: "page", path: "Plan.md", subpages: false },
				false,
				linked
			)
		).toEqual(["Plan.md"]);
	});

	test("a page and its subpages", () => {
		expect(
			exportPaths(
				FILES,
				{ kind: "page", path: "Plan.md", subpages: true },
				false
			)
		).toEqual(["Plan.md", "Plan/Goals.md", "Plan/Goals/Q1.md"]);
		expect(
			exportPaths(
				FILES,
				{ kind: "page", path: "Plan.md", subpages: true },
				true
			)
		).toEqual([
			"Plan.md",
			"Plan/Goals.md",
			"Plan/Goals/Q1.md",
			"Plan/diagram.png",
		]);
	});
});

describe("linkedPaths", () => {
	test("images and file links, beside the page and from the root, not pages or web links", () => {
		const text = [
			"![Photo](../attachments/photo%201.png)",
			'[Spec](<files/spec.pdf> "Spec")',
			"[Other page](Other.md)",
			"[Web](https://example.com/a.png)",
			"[Mail](mailto:a@b.c)",
			"![[scan.jpg]]",
		].join("\n");
		expect(linkedPaths("Notes/Plan.md", text).sort()).toEqual(
			[
				"attachments/photo 1.png",
				"Notes/files/spec.pdf",
				"attachments/scan.jpg",
				"files/spec.pdf",
				"scan.jpg",
			].sort()
		);
	});
});

describe("planImport", () => {
	test("keeps nesting and moves a page and its folder together on a clash", () => {
		const { targets } = planImport(
			["Plan.md", "Plan/Goals.md", "New.md", "attachments/a.png"],
			["Plan.md", "Plan", "attachments"]
		);
		expect(Object.fromEntries(targets)).toEqual({
			"attachments/a.png": "attachments/a.png",
			"New.md": "New.md",
			"Plan.md": "Plan 1.md",
			"Plan/Goals.md": "Plan 1/Goals.md",
		});
	});

	test("skips metadata and cleans paths from zips and folder picks", () => {
		const { targets } = planImport(
			[
				"./Notes/A.md",
				"__MACOSX/Notes/._A.md",
				"Notes/.DS_Store",
				"Notes\\B.md",
				".obsidian/app.json",
			],
			[]
		);
		expect(Object.fromEntries(targets)).toEqual({
			"./Notes/A.md": "Notes/A.md",
			"Notes\\B.md": "Notes/B.md",
		});
	});

	test("a loose file keeps its extension when renamed", () => {
		const { targets } = planImport(["photo.png"], ["photo.png"]);
		expect(targets.get("photo.png")).toBe("photo 1.png");
	});

	test("names compare without case", () => {
		const { targets } = planImport(["plan.md"], ["Plan.md"]);
		expect(targets.get("plan.md")).toBe("plan 1.md");
	});
});

test("cleanPath and isJunkPath", () => {
	expect(cleanPath("/a\\b.md")).toBe("a/b.md");
	expect(isJunkPath("x/Thumbs.db")).toBe(true);
	expect(isJunkPath("x/y.md")).toBe(false);
});

describe("withoutTitleHeading", () => {
	test("drops a first heading that repeats the title", () => {
		expect(
			withoutTitleHeading("# Trip plans\n\nPack light.\n", ["Trip plans"])
		).toBe("Pack light.\n");
	});
	test("compares like file names: case and spacing", () => {
		expect(withoutTitleHeading("\n#  trip PLANS  \nText", ["Trip plans"])).toBe(
			"Text"
		);
	});
	test("keeps front matter", () => {
		expect(
			withoutTitleHeading("---\ntags: [a]\n---\n# Plan\n\nGoals\n", ["Plan"])
		).toBe("---\ntags: [a]\n---\nGoals\n");
	});
	test("keeps a heading that says something else", () => {
		const text = "# Overview\n\nText\n";
		expect(withoutTitleHeading(text, ["Plan"])).toBe(text);
	});
	test("keeps a second-level heading and a heading further down", () => {
		const second = "## Plan\nText\n";
		expect(withoutTitleHeading(second, ["Plan"])).toBe(second);
		const later = "Intro\n# Plan\n";
		expect(withoutTitleHeading(later, ["Plan"])).toBe(later);
	});
	test("a page that is only its heading becomes empty", () => {
		expect(withoutTitleHeading("# Plan", ["Plan"])).toBe("");
	});
});
