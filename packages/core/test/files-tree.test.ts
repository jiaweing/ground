import { describe, expect, test } from "bun:test";
import { noteHeader } from "../src/files/note-header";
import { quickHeader } from "../src/files/quick-header";
import {
	buildTree,
	noteHead,
	sameNotes,
	type TreeNode,
} from "../src/files/tree";

const tree = (notes: Record<string, string>) =>
	buildTree(
		Object.entries(notes).map(([path, head]) => ({
			header: noteHeader(head),
			path,
		}))
	);

/** The tree as lines, indented by depth, folders with a slash. */
const lines = (nodes: TreeNode[], depth = 0): string[] =>
	nodes.flatMap((node) => [
		`${"  ".repeat(depth)}${node.title}${node.kind === "folder" ? "/" : ""}`,
		...lines(node.children, depth + 1),
	]);

describe("noteHeader", () => {
	test("reads the icon, order, title and database", () => {
		expect(
			noteHeader("---\nicon: 🌱\norder: a1\ntitle: What next?\n---\n")
		).toEqual({
			database: false,
			icon: "🌱",
			order: "a1",
			title: "What next?",
		});
	});

	test("reads Windows line endings", () => {
		expect(noteHeader("---\r\nicon: 🌱\r\n---\r\n").icon).toBe("🌱");
	});

	test("a note without closed front matter has none", () => {
		expect(noteHeader("").icon).toBeNull();
		expect(noteHeader("---\nicon: 🌱\n").icon).toBeNull();
	});
});

describe("quickHeader", () => {
	const quick = [
		"icon: 🌱\norder: a1\ntitle: What next?",
		"id: 0123abcd\ncreated: 2026-12-16T09:30:00+08:00\norder: 010",
		"title: \"A: b # c\"\nicon: '🇸🇬'",
		"title: null\norder:\nicon: ",
		"title: true\norder: 1e3",
		"icon: attachments/a b.png",
		"icon: 👩‍🚀",
		"tags:\n  - one\n  - two words\ntitle: Late",
		"tags:\n- one\n- two\n\ntitle: Late",
		"tags: [one, two]\ntitle: [a]",
		"title: 你好, world  \nfavorite: true",
		"cover: blue\ncover-position: 0.3",
		"",
	];
	const parsed = [
		"icon: ../out.png",
		"title: a: b",
		"title: a #b",
		"title: 'it''s'",
		'title: "a\\tb"',
		"title: a\n  b",
		"title: >\n  folded",
		"title: a\ntitle: b",
		"# note\ntitle: a",
		"title: *ref",
		"title: a\u00a0\norder: ~",
		"tags:\n  - one\n    - two",
		"tags:\n  - one\n- two",
		"tags:\n  - a: 1",
		"meta:\n  title: inner\ntitle: outer",
		"database:\n  schema: []",
		"database: null",
		"title:a",
		"just text",
		"title: a\r\n\torder: b",
	];
	const inHead = (yaml: string) => `---\n${yaml}\n---\n`;

	test("reads plain front matter by itself", () => {
		for (const yaml of quick) {
			const header = quickHeader(inHead(yaml));
			expect(header, yaml).not.toBeNull();
			expect(header, yaml).toEqual(noteHeader(inHead(yaml)));
		}
	});

	test("never differs from the parser", () => {
		for (const yaml of parsed) {
			const header = quickHeader(inHead(yaml));
			expect(header ?? noteHeader(inHead(yaml)), yaml).toEqual(
				noteHeader(inHead(yaml))
			);
		}
	});

	test("never differs from the parser on mixed lines", () => {
		const pieces = [...quick, ...parsed].flatMap((yaml) => yaml.split("\n"));
		let seed = 7;
		const pick = (count: number) => {
			seed = (seed * 48_271) % 2_147_483_647;
			return seed % count;
		};
		let read = 0;
		for (let run = 0; run < 4000; run += 1) {
			const yaml = Array.from(
				{ length: 1 + pick(4) },
				() => pieces[pick(pieces.length)]
			).join("\n");
			const header = quickHeader(inHead(yaml));
			if (header) {
				read += 1;
				expect(header, yaml).toEqual(noteHeader(inHead(yaml)));
			}
		}
		expect(read).toBeGreaterThan(200);
	});

	test("a note without front matter has none", () => {
		expect(quickHeader("")?.title).toBeNull();
		expect(quickHeader("---\ntitle: a\n")?.title).toBeNull();
	});
});

describe("noteHead", () => {
	test("ends at the closing line", () => {
		expect(noteHead("---\na: 1\n---\nText", true)).toBe("---\na: 1\n---\n");
		expect(noteHead("---\r\na: 1\r\n---\r\nText", false)).toBe(
			"---\na: 1\n---\n"
		);
		expect(noteHead("---\na: 1\n---", true)).toBe("---\na: 1\n---");
	});

	test("is empty without front matter", () => {
		expect(noteHead("", true)).toBe("");
		expect(noteHead("Text", false)).toBe("");
		expect(noteHead("---\na: 1\n", true)).toBe("");
	});

	test("asks for more when the text was cut", () => {
		expect(noteHead("---\na: 1\n", false)).toBeNull();
		expect(noteHead("---\na: 1\n---", false)).toBeNull();
	});
});

describe("buildTree", () => {
	test("a page holds the notes in the folder with its name", () => {
		expect(
			lines(tree({ "Plan.md": "", "Plan/Week 1.md": "", "Plan/Week 2.md": "" }))
		).toEqual(["Plan", "  Week 1", "  Week 2"]);
	});

	test("the folder may differ in case", () => {
		expect(lines(tree({ "Plan.md": "", "plan/Week 1.md": "" }))).toEqual([
			"Plan",
			"  Week 1",
		]);
	});

	test("a folder without a page is a folder", () => {
		expect(
			lines(tree({ "Notes/B.md": "", "Notes/Deep/A.md": "", "Z.md": "" }))
		).toEqual(["Notes/", "  B", "  Deep/", "    A", "Z"]);
	});

	test("pages with an order come first, then by title", () => {
		expect(
			lines(
				tree({
					"Note 2.md": "",
					"Note 10.md": "",
					"Z.md": "---\norder: a0\n---\n",
				})
			)
		).toEqual(["Z", "Note 2", "Note 10"]);
	});

	test("files come after the pages, with their whole name", () => {
		const nodes = tree({
			"Plan.md": "",
			"Plan/Budget.xlsx": "",
			"Plan/Week 1.md": "",
			"Scan 2.pdf": "",
			"Scan 10.pdf": "",
			"Zoo.md": "",
		});
		expect(lines(nodes)).toEqual([
			"Plan",
			"  Week 1",
			"  Budget.xlsx",
			"Zoo",
			"Scan 2.pdf",
			"Scan 10.pdf",
		]);
		expect(nodes.at(-1)?.kind).toBe("file");
	});

	test("paths are the files' own", () => {
		const [page] = tree({ "Plan.md": "", "plan/Week 1.md": "" });
		expect(page?.path).toBe("Plan.md");
		expect(page?.children[0]?.path).toBe("plan/Week 1.md");
	});
});

describe("sameNotes", () => {
	const note = { head: "", path: "A.md", stamp: "1" };

	test("sees a changed, added or renamed note", () => {
		expect(sameNotes([note], [{ ...note }])).toBe(true);
		expect(sameNotes([note], [{ ...note, stamp: "2" }])).toBe(false);
		expect(sameNotes([note], [{ ...note, path: "B.md" }])).toBe(false);
		expect(sameNotes([note], [note, note])).toBe(false);
	});
});
