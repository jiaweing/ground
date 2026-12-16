import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { FILE_EXTENSIONS, fileKindOf, fileTypeOf } from "../src/files/kinds";

const RUST = new URL(
	"../../../apps/web/src-tauri/src/file.rs",
	import.meta.url
);
const FILES = /const FILES: &\[&str\] = &\[([^\]]*)\]/;
const QUOTED = /"([^"]+)"/g;

describe("the files Ground opens", () => {
	test("the desktop app lists the same ones", () => {
		const [, list = ""] = readFileSync(RUST, "utf8").match(FILES) ?? [];
		const found = Array.from(list.matchAll(QUOTED), ([, name]) => name);
		expect(found.sort()).toEqual([...FILE_EXTENSIONS].sort());
	});

	test("each has a media type", () => {
		for (const extension of FILE_EXTENSIONS) {
			expect(fileTypeOf(`a.${extension}`)).not.toBe("");
		}
	});

	test("the kind is in the extension, in any case", () => {
		expect(fileKindOf("Trip/Scan.PDF")).toBe("pdf");
		expect(fileKindOf("Letter.docx")).toBe("document");
		expect(fileKindOf("Costs.v2.xlsx")).toBe("sheet");
	});

	test("anything else is not opened", () => {
		expect(fileKindOf("Setup.exe")).toBeNull();
		expect(fileKindOf("Trip.pdf/Makefile")).toBeNull();
		expect(fileTypeOf("Setup.exe")).toBe("");
	});
});
