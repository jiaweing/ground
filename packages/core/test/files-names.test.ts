import { describe, expect, test } from "bun:test";
import {
	attachmentFileName,
	attachmentPathFor,
	compareTitles,
	fileStemForTitle,
	isReservedName,
	MAX_STEM_LENGTH,
	nameForTitle,
	nameKey,
	splitExtension,
	titleFromFile,
	titleKeyFor,
	uniqueStem,
} from "../src/files/names";
import { workspacePath } from "../src/files/paths";

describe("fileStemForTitle", () => {
	test("keeps a plain title", () => {
		expect(fileStemForTitle("Launch plan")).toBe("Launch plan");
	});

	test("replaces every forbidden character with a space", () => {
		expect(fileStemForTitle('a\\b/c:d*e?f"g<h>i|j#k^l[m]n')).toBe(
			"a b c d e f g h i j k l m n"
		);
	});

	test("replaces control characters and collapses whitespace", () => {
		expect(fileStemForTitle("a\tb\n\nc\u0007d   e")).toBe("a b c d e");
	});

	test("trims leading and trailing dots and spaces", () => {
		expect(fileStemForTitle("  ..Notes.. ")).toBe("Notes");
		expect(fileStemForTitle("Q: what?")).toBe("Q what");
	});

	test("prefixes Windows device names", () => {
		expect(fileStemForTitle("CON")).toBe("_CON");
		expect(fileStemForTitle("nul")).toBe("_nul");
		expect(fileStemForTitle("com1")).toBe("_com1");
		expect(fileStemForTitle("LPT9.txt")).toBe("_LPT9.txt");
		expect(fileStemForTitle("Console")).toBe("Console");
		expect(fileStemForTitle("COM0")).toBe("_COM0");
		expect(fileStemForTitle("COM10")).toBe("COM10");
	});

	test("caps the length on a grapheme boundary", () => {
		const long = "a".repeat(400);
		expect(fileStemForTitle(long)).toHaveLength(MAX_STEM_LENGTH);
		const emoji = `${"b".repeat(MAX_STEM_LENGTH - 1)}👍🏽`;
		expect(fileStemForTitle(emoji)).toBe("b".repeat(MAX_STEM_LENGTH - 1));
	});

	test("does not end on a space or dot after cutting", () => {
		const title = `${"a".repeat(MAX_STEM_LENGTH - 1)} tail`;
		expect(fileStemForTitle(title)).toBe("a".repeat(MAX_STEM_LENGTH - 1));
	});

	test("gives Untitled for a title with nothing left", () => {
		expect(fileStemForTitle("")).toBe("Untitled");
		expect(fileStemForTitle(" ?/ . ")).toBe("Untitled");
	});

	test("keeps Unicode letters and emoji", () => {
		expect(fileStemForTitle("Café 🚀 計画")).toBe("Café 🚀 計画");
	});
});

describe("isReservedName", () => {
	test("checks the part before the first dot", () => {
		expect(isReservedName("aux")).toBe(true);
		expect(isReservedName("AUX.backup")).toBe(true);
		expect(isReservedName("auxiliary")).toBe(false);
	});

	test("covers COM0, LPT0, superscript digits and the console names", () => {
		for (const stem of [
			"COM0",
			"LPT0",
			"COM\u00b9",
			"COM\u00b2",
			"COM\u00b3",
			"LPT\u00b9",
			"LPT\u00b2",
			"LPT\u00b3",
			"CONIN$",
			"CONOUT$",
		]) {
			for (const name of [
				stem,
				stem.toLowerCase(),
				`${stem}.txt`,
				`${stem} .a.b`,
			]) {
				expect(isReservedName(name)).toBe(true);
			}
			expect(fileStemForTitle(stem)).toBe(`_${stem}`);
		}
		for (const name of ["COM10", "LPT\u2074", "CONIN", "CONOUT$1", "conin$x"]) {
			expect(isReservedName(name)).toBe(false);
		}
	});
});

describe("uniqueStem and nameForTitle", () => {
	test("compares siblings case-insensitively and normalized", () => {
		expect(nameKey("Café")).toBe(nameKey("Café"));
		const taken = new Set(["notes", "notes 1"].map(nameKey));
		expect(uniqueStem("Notes", taken)).toBe("Notes 2");
		expect(uniqueStem("Other", taken)).toBe("Other");
	});

	test("adds the same suffix to the stem and the title", () => {
		expect(nameForTitle("Ideas", ["ideas"])).toEqual({
			stem: "Ideas 1",
			title: "Ideas 1",
		});
		expect(nameForTitle("Q: next?", ["Q next"])).toEqual({
			stem: "Q next 1",
			title: "Q: next? 1",
		});
	});

	test("names an empty title Untitled", () => {
		expect(nameForTitle("", [])).toEqual({
			stem: "Untitled",
			title: "Untitled",
		});
		expect(nameForTitle("", ["Untitled"])).toEqual({
			stem: "Untitled 1",
			title: "Untitled 1",
		});
	});

	test("keeps a suffixed stem within the length limit", () => {
		const title = "x".repeat(MAX_STEM_LENGTH);
		const { stem } = nameForTitle(title, [title]);
		expect(stem).toHaveLength(MAX_STEM_LENGTH);
		expect(stem.endsWith(" 1")).toBe(true);
	});
});

describe("titleFromFile and titleKeyFor", () => {
	test("uses the file name when there is no title key", () => {
		expect(titleFromFile("Launch plan", null)).toBe("Launch plan");
	});

	test("uses the title key while it maps to the file name", () => {
		expect(titleFromFile("Q next", "Q: next?")).toBe("Q: next?");
		expect(titleFromFile("Q next 1", "Q: next? 1")).toBe("Q: next? 1");
	});

	test("uses the file name after a rename outside Ground", () => {
		expect(titleFromFile("Renamed", "Q: next?")).toBe("Renamed");
	});

	test("writes a title key only when the file name cannot hold the title", () => {
		expect(titleKeyFor("Launch plan", "Launch plan")).toBeNull();
		expect(titleKeyFor("Q: next?", "Q next")).toBe("Q: next?");
		expect(titleKeyFor("", "Untitled")).toBeNull();
	});
});

describe("compareTitles", () => {
	test("sorts numbers naturally and ignores case", () => {
		const titles = ["Note 10", "note 2", "Note 1", "apple"];
		expect([...titles].sort(compareTitles)).toEqual([
			"apple",
			"Note 1",
			"note 2",
			"Note 10",
		]);
	});
});

describe("attachments", () => {
	test("splits an extension", () => {
		expect(splitExtension("cover.PNG")).toEqual({
			extension: ".png",
			stem: "cover",
		});
		expect(splitExtension("README")).toEqual({ extension: "", stem: "README" });
		expect(splitExtension("archive.tar.gz")).toEqual({
			extension: ".gz",
			stem: "archive.tar",
		});
	});

	test("gives a unique, safe attachment name", () => {
		const taken = new Set(["cover.png", "cover 1.png"].map(nameKey));
		expect(attachmentFileName("Cover.png", taken)).toBe("Cover 2.png");
		expect(attachmentFileName("a/b:c.jpg", new Set())).toBe("a b c.jpg");
		expect(attachmentFileName(".png", new Set())).toBe("attachment.png");
		expect(attachmentFileName("con.pdf", new Set())).toBe("_con.pdf");
		expect(attachmentFileName("CONOUT$.log", new Set())).toBe("_CONOUT$.log");
	});

	test("strips hidden characters from an attachment name", () => {
		const none = new Set<string>();
		expect(attachmentFileName("photo\u202egnp.exe", none)).toBe("photognp.exe");
		expect(attachmentFileName("in\u200bvoice\u2066.pdf\u2069", none)).toBe(
			"invoice.pdf"
		);
		expect(attachmentFileName("\ufeffcover.png\u2028", none)).toBe("cover.png");
		expect(attachmentFileName("\u200b\u200d.png", none)).toBe("attachment.png");
		expect(attachmentPathFor("x\u061c.p\u200fng", none)).toBe(
			"attachments/x.png"
		);
	});

	test("puts every attachment under attachments/, whatever its name", () => {
		const none = new Set<string>();
		expect(attachmentPathFor("cover.png", none)).toBe("attachments/cover.png");
		expect(attachmentPathFor("NUL.txt", none)).toBe("attachments/_NUL.txt");
		const taken = new Set([nameKey("cover.png")]);
		expect(attachmentPathFor("Cover.png", taken)).toBe(
			"attachments/Cover 1.png"
		);
		const hostile = [
			"../../etc/passwd",
			"..\\..\\boot.ini",
			"a\u0000b\u202e.png",
			"C:evil.exe",
			"..",
			".. ",
			"a/b/../c.png",
			"name.",
			"com1",
			"x./",
			"x.:",
		];
		for (const name of hostile) {
			const path = attachmentPathFor(name, none);
			expect(path.startsWith("attachments/")).toBe(true);
			expect(path.split("/")).toHaveLength(2);
			expect(workspacePath(path)).toBe(path);
		}
	});
});
