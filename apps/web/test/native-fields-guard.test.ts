import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * The browser's own date fields and `<select>` menus look nothing like the
 * app. Dates use `DatePicker` (apps/web/src/components/date-picker.tsx) and
 * menus the `Select` of packages/ui.
 */
const ROOT = join(import.meta.dir, "../../..");

const DATE_FIELD =
	/\btype=(?:\{[^}]*)?["'`](?:date|datetime-local|month|time|week)["'`]/;
/** A type worked out elsewhere, which can hide a date field. */
const PASSED_TYPE = /\btype=\{\s*[\w.]+\s*\}/;
/** The calendar draws its month and year dropdowns with native selects. */
const SELECT =
	/<select[\s>]|createElement\(\s*["']select["']|NativeSelect\b|captionLayout="dropdown/;

/** Shared parts that hand on the type they are given. */
const PASSED_TYPE_ALLOWED = [
	"packages/ui/src/components/input-group.tsx",
	"packages/ui/src/components/input.tsx",
];
/** The month and year dropdowns of a date cell in a table. */
const SELECT_ALLOWED = [
	"apps/web/src/components/data-grid/data-grid-cell-variants.tsx",
];

const sources: { file: string; text: string }[] = [];
for (const group of ["apps", "packages"]) {
	for (const name of readdirSync(join(ROOT, group))) {
		const folder = `${group}/${name}/src`;
		if (!existsSync(join(ROOT, folder))) {
			continue;
		}
		const files = readdirSync(join(ROOT, folder), { recursive: true });
		for (const found of files) {
			const file = `${folder}/${String(found).replaceAll("\\", "/")}`;
			if (file.endsWith(".tsx")) {
				sources.push({ file, text: readFileSync(join(ROOT, file), "utf8") });
			}
		}
	}
}

const filesWith = (pattern: RegExp): string[] => {
	const found = sources.filter(({ text }) => pattern.test(text));
	return found.map(({ file }) => file).sort();
};

describe("native fields", () => {
	test("no date or time field opens the browser's own picker", () => {
		expect(sources.length).toBeGreaterThan(100);
		expect(filesWith(DATE_FIELD)).toEqual([]);
		expect(filesWith(PASSED_TYPE)).toEqual(PASSED_TYPE_ALLOWED);
	});

	test("no menu is the browser's own select", () => {
		expect(filesWith(SELECT)).toEqual(SELECT_ALLOWED);
	});

	test("the checks see a native field", () => {
		expect(DATE_FIELD.test('<Input type="date" />')).toBe(true);
		expect(DATE_FIELD.test('type={day ? "date" : "text"}')).toBe(true);
		expect(DATE_FIELD.test('<Input type="text" />')).toBe(false);
		expect(PASSED_TYPE.test("<Input type={inputType} />")).toBe(true);
		expect(SELECT.test('<select id="sort">')).toBe(true);
		expect(SELECT.test("<Select value={sort}>")).toBe(false);
	});
});
