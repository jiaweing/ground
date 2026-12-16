/**
 * A spreadsheet as plain rows for the sheet view. read-sheets.ts makes them in
 * a worker, so a large file never holds up the app.
 */

/** Text as Excel shows it; `number` marks a value that sits on the right. */
export type SheetCell = string | { number: string };

export interface SheetRow {
	/** The row's own number, from 1: hidden rows are left out. */
	at: number;
	cells: SheetCell[];
}

export interface Sheet {
	/** The columns that are not hidden: `at` counts from 0. */
	columns: { at: number; width: number }[];
	name: string;
	rows: SheetRow[];
}

export const textOf = (cell: SheetCell | undefined): string =>
	typeof cell === "object" ? cell.number : (cell ?? "");

const LETTERS = 26;
const A = 65;

/** A, B, ... Z, AA: the letters of the column at `index`, from 0. */
export const columnLetters = (index: number): string => {
	let letters = "";
	for (let rest = index; rest >= 0; rest = Math.floor(rest / LETTERS) - 1) {
		letters = String.fromCharCode(A + (rest % LETTERS)) + letters;
	}
	return letters;
};
