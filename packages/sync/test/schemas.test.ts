import { describe, expect, test } from "bun:test";
import { MAX_DEVICE_NAME } from "../src/constants";
import { deviceNameSchema, fileNameSchema, wireFileName } from "../src/schemas";

describe("fileNameSchema", () => {
	test("takes plain file names", () => {
		for (const name of [
			"cover.png",
			"cover image 2.png",
			"console.log",
			"auxiliary.txt",
			"com10.txt",
			"lpt.pdf",
			"Notes, draft (v2).md",
		]) {
			expect(fileNameSchema.safeParse(name).success).toBe(true);
		}
	});

	test("refuses names Windows reserves, with any extension and any case", () => {
		const reserved = [
			"CON",
			"PRN",
			"AUX",
			"NUL",
			"CONIN$",
			"CONOUT$",
			"COM\u00b9",
			"COM\u00b2",
			"COM\u00b3",
			"LPT\u00b9",
			"LPT\u00b2",
			"LPT\u00b3",
		];
		for (let digit = 0; digit <= 9; digit += 1) {
			reserved.push(`COM${digit}`, `LPT${digit}`);
		}
		for (const stem of reserved) {
			for (const name of [
				stem,
				stem.toLowerCase(),
				`${stem}.txt`,
				`${stem.toLowerCase()}.tar.gz`,
				`${stem} .png`,
			]) {
				expect(fileNameSchema.safeParse(name).success).toBe(false);
			}
		}
	});

	test("refuses names ending in a dot or a space", () => {
		for (const name of ["cover.png.", "cover.png ", "cover...", "a. "]) {
			expect(fileNameSchema.safeParse(name).success).toBe(false);
		}
	});

	test("refuses hidden characters rather than stripping them", () => {
		for (const name of [
			"photo\u202egnp.exe",
			"in\u200bvoice.pdf",
			"cover\u2066.png",
			"\ufeffcover.png",
			"a\u0000b.png",
			"a\tb.png",
			"line\u2028break.txt",
			"mark\u061c.txt",
			"joiner\u2060.txt",
			"next\u0085line.txt",
		]) {
			expect(fileNameSchema.safeParse(name).success).toBe(false);
		}
	});

	test("still refuses folders, dot files and characters Windows refuses", () => {
		for (const name of ["../evil", "a/b.png", "a\\b.png", ".hidden", "a:b"]) {
			expect(fileNameSchema.safeParse(name).success).toBe(false);
		}
	});
});

describe("deviceNameSchema", () => {
	test("trims a plain name", () => {
		expect(deviceNameSchema.parse("  Jia's laptop ")).toBe("Jia's laptop");
	});

	test("strips control characters", () => {
		expect(deviceNameSchema.parse("Desk\u0000top\u0007\n")).toBe("Desktop");
		expect(deviceNameSchema.parse("\tPhone\u007f\u0085")).toBe("Phone");
	});

	test("strips bidi overrides and isolates", () => {
		const overrides = [
			"\u202a",
			"\u202b",
			"\u202c",
			"\u202d",
			"\u202e",
			"\u2066",
			"\u2067",
			"\u2068",
			"\u2069",
		];
		for (const mark of overrides) {
			expect(deviceNameSchema.parse(`Lap${mark}top`)).toBe("Laptop");
		}
		expect(deviceNameSchema.parse("\u202egnp.exe\u202c")).toBe("gnp.exe");
	});

	test("strips zero-width, format and separator characters", () => {
		expect(deviceNameSchema.parse("Lap\u200btop\u200c\u200d")).toBe("Laptop");
		expect(deviceNameSchema.parse("\ufeffDesk\u2060top\u061c")).toBe("Desktop");
		expect(deviceNameSchema.parse("Pho\u200e\u200fne\u2028\u2029")).toBe(
			"Phone"
		);
	});

	test("refuses a name made only of zero-width characters", () => {
		expect(
			deviceNameSchema.safeParse("\u200b\u200c\u200d\u2060\ufeff").success
		).toBe(false);
		expect(deviceNameSchema.safeParse("\u200b \u200b").success).toBe(false);
	});

	test("trims what stripping exposes and refuses a name with nothing left", () => {
		expect(deviceNameSchema.parse("\u202e  Desk  \u202c")).toBe("Desk");
		expect(deviceNameSchema.safeParse("\u202e\u0000 \u2066").success).toBe(
			false
		);
	});

	test("counts the length after stripping", () => {
		const name = "a".repeat(MAX_DEVICE_NAME);
		expect(deviceNameSchema.parse(`${name}\u202e\u0000`)).toBe(name);
		expect(deviceNameSchema.parse(`\u200b${name}\u200b\ufeff`)).toBe(name);
		expect(deviceNameSchema.safeParse(`${name}b`).success).toBe(false);
	});
});

describe("wireFileName", () => {
	test("turns any local name into one a peer accepts", () => {
		for (const name of [
			"photo‮gnp.exe",
			"family \u{1f468}‍\u{1f469}‍\u{1f467}.png",
			"CON.png",
			"com1",
			"a.png.",
			"trailing space ",
			".hidden",
			"x/y.png",
			"a:b.png",
			"",
		]) {
			expect(fileNameSchema.safeParse(wireFileName(name)).success).toBe(true);
		}
	});

	test("keeps a plain name as it is", () => {
		expect(wireFileName("cover image 2.png")).toBe("cover image 2.png");
	});
});
