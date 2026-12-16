import { read, type WorkBook, type WorkSheet } from "@e965/xlsx";
import { decodeText } from "@/lib/decode-text";
import {
	type Sheet,
	type SheetCell,
	type SheetRow,
	textOf,
} from "@/lib/sheets";

const NARROWEST = 32;
const WIDEST = 480;
/** The least a column is, in a file that says nothing of its columns. */
const COLUMN = 96;
/** Pixels of a digit, and the room beside the text, in such a file. */
const DIGIT = 8.5;
const PADDING = 20;
/** The same for the widths a file has, which are in characters of its own font. */
const CHARACTER = 7.5;
const ROOM = 8;
/** Rows read for the widths of those columns. */
const SAMPLE = 200;

const PLAIN = /\.(csv|tsv)$/i;
const TABS = /\.tsv$/i;
const BYTE_ORDER_MARK = /^﻿/;

interface RawCell {
	t?: string;
	v?: unknown;
	w?: string;
}

const cellOf = (cell: RawCell | undefined): SheetCell => {
	if (!cell || cell.v === undefined || cell.v === null) {
		return "";
	}
	const text = cell.w ?? String(cell.v);
	return cell.t === "n" || cell.t === "d" ? { number: text } : text;
};

/** The rows in view, up to the last one with something in it. */
const rowsOf = (sheet: WorkSheet): SheetRow[] => {
	const data = (sheet["!data"] ?? []) as (RawCell[] | undefined)[];
	const rows: SheetRow[] = [];
	let last = 0;
	// An index loop: rows without a cell are holes in the array.
	for (let index = 0; index < data.length; index += 1) {
		if (sheet["!rows"]?.[index]?.hidden) {
			continue;
		}
		const cells = Array.from(data[index] ?? [], cellOf);
		const end = cells.findLastIndex((cell) => cell !== "") + 1;
		cells.length = end;
		rows.push({ at: index + 1, cells });
		if (end > 0) {
			last = rows.length;
		}
	}
	rows.length = last;
	return rows;
};

const sheetOf = (name: string, sheet: WorkSheet): Sheet => {
	const rows = rowsOf(sheet);
	const sizes = sheet["!cols"] ?? [];
	const sample = rows.slice(0, SAMPLE);
	const guess = (at: number): number => {
		const longest = sample.reduce(
			(most, row) => Math.max(most, textOf(row.cells[at]).length),
			0
		);
		return Math.max(COLUMN, longest * DIGIT + PADDING);
	};
	const count = rows.reduce((most, row) => Math.max(most, row.cells.length), 0);
	const columns: Sheet["columns"] = [];
	for (let at = 0; at < count; at += 1) {
		if (!sizes[at]?.hidden) {
			const set = sizes[at]?.width;
			const width = set ? set * CHARACTER + ROOM : guess(at);
			columns.push({
				at,
				width: Math.round(Math.min(WIDEST, Math.max(NARROWEST, width))),
			});
		}
	}
	return { columns, name, rows };
};

const open = (name: string, bytes: Uint8Array): WorkBook =>
	PLAIN.test(name)
		? read(decodeText(bytes).replace(BYTE_ORDER_MARK, ""), {
				dense: true,
				// `raw` keeps values as the file has them: 007 stays 007.
				raw: true,
				type: "string",
				...(TABS.test(name) ? { FS: "\t" } : {}),
			})
		: read(bytes, { cellStyles: true, dense: true, type: "array" });

/** Every sheet of the file that is not hidden. Throws when it cannot be read. */
export const readSheets = (name: string, bytes: Uint8Array): Sheet[] => {
	const book = open(name, bytes);
	const about = book.Workbook?.Sheets ?? [];
	return book.SheetNames.flatMap((title, index) => {
		const sheet = book.Sheets[title];
		return sheet && !about[index]?.Hidden ? [sheetOf(title, sheet)] : [];
	});
};
