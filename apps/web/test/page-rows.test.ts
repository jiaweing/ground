import { describe, expect, test } from "bun:test";
import { findPath, levelOf, linesOf } from "../src/lib/page-rows";
import { branchesPath, wayPath } from "../src/lib/tree-lines";
import type { TreeNode } from "../src/lib/workspace";

const page = (path: string, children: TreeNode[] = []): TreeNode => ({
	children,
	database: false,
	icon: null,
	kind: "page",
	order: null,
	path,
	title: path,
});

const ROWS: TreeNode = { ...page("rows", [page("row")]), database: true };

// a > (b > (c, d), e), f, rows
const TREE = [
	page("a", [page("b", [page("c"), page("d")]), page("e")]),
	page("f"),
	ROWS,
];

const lines = (...open: string[]) => linesOf(TREE, new Set(open));

const shape = (...open: string[]) =>
	lines(...open).map((line) => [line.node.path, line.depth, ...line.trunks]);

describe("linesOf", () => {
	test("closed rows hide what is inside", () => {
		expect(shape()).toEqual([
			["a", 0],
			["f", 0],
			["rows", 0],
		]);
	});

	test("a branch runs on past the rows inside an earlier sibling", () => {
		expect(shape("a", "b")).toEqual([
			["a", 0],
			["b", 1],
			["c", 2, 1],
			["d", 2, 1],
			["e", 1],
			["f", 0],
			["rows", 0],
		]);
	});

	test("an open page without pages says so, and a database never opens", () => {
		const open = lines("f", "rows");
		expect(open.map((line) => line.empty)).toEqual([false, false, true, false]);
		expect(open[2]).toMatchObject({ depth: 1, parent: "f" });
		expect(open[3]?.chevron).toBe(false);
	});
});

describe("branches", () => {
	test("no lines while only the top level shows", () => {
		expect(branchesPath(lines(), 28)).toBe("");
	});

	test("the last row ends its branch, the others run on", () => {
		// From below the chevron of `a` into `b`, on to `e`, and no further.
		expect(branchesPath(lines("a"), 28)).toBe(
			"M14 28V34Q14 42 22 42H23M14 34V56M14 56V62Q14 70 22 70H45"
		);
	});

	test("a tall row leaves the same room under the chevron", () => {
		expect(branchesPath(lines("a"), 44).startsWith("M14 36V58")).toBe(true);
	});

	test("a window of a long list draws its own rows only", () => {
		const all = lines("a", "b");
		const parts = all.map((_, index) =>
			branchesPath(all, 28, index, index + 1)
		);
		expect(parts.join("")).toBe(branchesPath(all, 28));
	});

	test("the way goes through each page down to the open one", () => {
		const all = lines("a", "b");
		expect(wayPath(all, 28, ["a", "b", "d"])).toBe(
			"M14 28V34Q14 42 22 42H23M32 56V90Q32 98 40 98H63"
		);
		expect(wayPath(all, 28, ["f"])).toBe("");
		// `b` is closed: the way ends at it.
		expect(wayPath(lines("a"), 28, ["a", "b", "d"])).toBe(
			"M14 28V34Q14 42 22 42H23"
		);
	});
});

describe("levelOf", () => {
	const at = (...args: Parameters<typeof levelOf>) =>
		levelOf(...args).map((node) => node.path);

	test("starts where the open page is", () => {
		expect(at(TREE, "c", null)).toEqual(["a", "b"]);
		expect(at(TREE, "f", null)).toEqual([]);
		expect(at(TREE, null, null)).toEqual([]);
		expect(at(TREE, "gone", null)).toEqual([]);
	});

	test("stops above a database", () => {
		expect(at(TREE, "row", null)).toEqual([]);
	});

	test("stays where the user went until another page opens", () => {
		expect(at(TREE, "c", { page: "c", path: null })).toEqual([]);
		expect(at(TREE, "c", { page: "c", path: "a" })).toEqual(["a"]);
		expect(at(TREE, "f", { page: "c", path: "a" })).toEqual([]);
	});

	test("goes back to the open page when that place is gone", () => {
		expect(at(TREE, "c", { page: "c", path: "gone" })).toEqual(["a", "b"]);
	});
});

test("findPath gives a page with the ones it sits in", () => {
	expect(findPath(TREE, "d")?.map((node) => node.path)).toEqual([
		"a",
		"b",
		"d",
	]);
	expect(findPath(TREE, "gone")).toBeNull();
});
