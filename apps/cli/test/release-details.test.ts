import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { VERSION } from "../src/version";

// The CLI ships as ground-windows-x64.exe (and friends) in the desktop app's
// release, and Windows shows its version and publisher next to the installer's.
const tauriDir = join(import.meta.dir, "..", "..", "web", "src-tauri");
const COMPANY_LINE = /^VIAddVersionKey "CompanyName" "([^"]+)"/m;

async function tauriConfig(): Promise<{
	version: string;
	bundle: { publisher: string };
}> {
	return JSON.parse(await readFile(join(tauriDir, "tauri.conf.json"), "utf8"));
}

describe("release details", () => {
	test("the CLI has the desktop app's version", async () => {
		expect(VERSION).toBe((await tauriConfig()).version);
	});

	test("the installer's CompanyName is the bundle publisher", async () => {
		const hooks = await readFile(
			join(tauriDir, "windows", "installer-hooks.nsh"),
			"utf8"
		);
		const company = hooks.match(COMPANY_LINE);
		expect(company?.[1]).toBe((await tauriConfig()).bundle.publisher);
	});
});
