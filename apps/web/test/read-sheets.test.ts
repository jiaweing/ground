import { describe, expect, test } from "bun:test";
import { utils, write } from "@e965/xlsx";
import { decodeText } from "../src/lib/decode-text";
import { readSheets } from "../src/lib/read-sheets";
import { columnLetters, textOf } from "../src/lib/sheets";

const text = (value: string) => new TextEncoder().encode(value);

const rows = (name: string, bytes: Uint8Array) =>
	readSheets(name, bytes)[0]?.rows.map((row) => row.cells.map(textOf));

describe("readSheets", () => {
	test("a CSV keeps its values as written", () => {
		expect(rows("a.csv", text('\uFEFFCode,Name\n007,"Lee, Jo"\n'))).toEqual([
			["Code", "Name"],
			["007", "Lee, Jo"],
		]);
	});

	test("a TSV splits at tabs", () => {
		expect(rows("a.tsv", text("A, b\tC\n"))).toEqual([["A, b", "C"]]);
	});

	test("numbers show in their own format, hidden parts stay out", () => {
		const book = utils.book_new();
		const sheet = utils.aoa_to_sheet([
			["Item", "Secret", "Cost"],
			["Map", "x", { t: "n", v: 1234.5, z: "#,##0.00" }],
			["Skipped", "x", 1],
			[],
			["Last", "", ""],
		]);
		sheet["!cols"] = [{}, { hidden: true }, {}];
		sheet["!rows"] = [{}, {}, { hidden: true }];
		utils.book_append_sheet(book, sheet, "Costs");
		utils.book_append_sheet(book, utils.aoa_to_sheet([["x"]]), "Hidden");
		book.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };
		const bytes = new Uint8Array(
			write(book, { bookType: "xlsx", cellStyles: true, type: "array" })
		);
		const sheets = readSheets("a.xlsx", bytes);
		expect(sheets.map(({ name }) => name)).toEqual(["Costs"]);
		expect(sheets[0]?.columns.map(({ at }) => at)).toEqual([0, 2]);
		expect(sheets[0]?.rows.map(({ at }) => at)).toEqual([1, 2, 4, 5]);
		expect(sheets[0]?.rows[1]?.cells[2]).toEqual({ number: "1,234.50" });
	});
});

test("columnLetters counts as Excel does", () => {
	expect([0, 25, 26, 51, 702].map(columnLetters)).toEqual([
		"A",
		"Z",
		"AA",
		"AZ",
		"AAA",
	]);
});

describe("decodeText", () => {
	test("reads UTF-8, a UTF-8 cut short, UTF-16 and the Windows encoding", () => {
		expect(decodeText(text("Zoë"))).toBe("Zoë");
		expect(decodeText(text("Zoë").slice(0, 3))).toBe("Zo");
		expect(decodeText(new Uint8Array([0xff, 0xfe, 0x5a, 0]))).toBe("Z");
		expect(decodeText(new Uint8Array([0x5a, 0x6f, 0xeb, 0x21]))).toBe("Zoë!");
	});
});
