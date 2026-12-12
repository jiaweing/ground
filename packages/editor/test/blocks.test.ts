import { describe, expect, test } from "bun:test";
import {
	BLOCK_ITEMS,
	BLOCK_KINDS,
	filterBlockItems,
	getBlockItem,
	shouldCloseSlashMenu,
} from "../src/lib/blocks";

const kinds = (query: string) => filterBlockItems(query).map((i) => i.kind);

describe("block catalog", () => {
	test("has exactly one item per block kind, in kind order", () => {
		expect(BLOCK_ITEMS.map((item) => item.kind)).toEqual([...BLOCK_KINDS]);
	});

	test("every item has a label and at least one alias", () => {
		for (const item of BLOCK_ITEMS) {
			expect(item.label.length).toBeGreaterThan(0);
			expect(item.aliases.length).toBeGreaterThan(0);
		}
	});

	test("markdown shortcuts are unique", () => {
		const shortcuts = BLOCK_ITEMS.flatMap((item) =>
			item.shortcut ? [item.shortcut] : []
		);
		expect(new Set(shortcuts).size).toBe(shortcuts.length);
	});

	test("only text-like blocks can be turned into", () => {
		const turnInto = BLOCK_ITEMS.filter((item) => item.turnInto).map(
			(item) => item.kind
		);
		expect(turnInto).toEqual([
			"p",
			"h1",
			"h2",
			"h3",
			"ul",
			"ol",
			"todo",
			"toggle",
			"blockquote",
			"callout",
			"code_block",
		]);
	});

	test("getBlockItem returns the item for a kind", () => {
		expect(getBlockItem("callout").label).toBe("Callout");
		expect(getBlockItem("page_link").shortcut).toBe("[[");
	});

	test("getBlockItem throws on an unknown kind", () => {
		expect(() => getBlockItem("nope" as never)).toThrow(
			"Unknown block kind nope"
		);
	});
});

describe("filterBlockItems", () => {
	test("an empty or blank query returns the whole catalog as a copy", () => {
		const all = filterBlockItems("   ");
		expect(all).toEqual([...BLOCK_ITEMS]);
		expect(all).not.toBe(BLOCK_ITEMS);
	});

	test("matches label prefixes case-insensitively", () => {
		expect(kinds("HEAD")).toEqual(["h1", "h2", "h3"]);
	});

	test("matches aliases", () => {
		expect(kinds("bullet")).toEqual(["ul"]);
		expect(kinds("wikilink")).toEqual(["page_link"]);
	});

	test("matches the start of any word in a label or alias", () => {
		expect(kinds("list")).toEqual(["ul", "ol", "todo", "toggle"]);
		expect(kinds("page")).toEqual(["page", "page_link"]);
	});

	test("does not match the middle of a word", () => {
		expect(kinds("ading")).toEqual([]);
	});

	test("keeps catalog order and trims the query", () => {
		expect(kinds("  code ")).toEqual(["code_block"]);
		expect(kinds("t")).toEqual([
			"p",
			"h1",
			"todo",
			"toggle",
			"table",
			"page_link",
		]);
	});

	test("filters a custom item list", () => {
		const items = [getBlockItem("hr"), getBlockItem("img")];
		expect(filterBlockItems("photo", items).map((i) => i.kind)).toEqual([
			"img",
		]);
	});
});

describe("shouldCloseSlashMenu", () => {
	test("stays open while there are matches", () => {
		expect(shouldCloseSlashMenu("he", 3)).toBe(false);
	});

	test("stays open after one unmatched character", () => {
		expect(shouldCloseSlashMenu("z", 0)).toBe(false);
	});

	test("closes after two typed characters with no match", () => {
		expect(shouldCloseSlashMenu("zq", 0)).toBe(true);
	});

	test("ignores surrounding spaces when counting characters", () => {
		expect(shouldCloseSlashMenu(" z ", 0)).toBe(false);
	});
});
