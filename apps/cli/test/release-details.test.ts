import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { VERSION } from "../src/version";
import { largestFirst } from "../src/windows-icon";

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

	test("the CLI's Windows icon starts with the 256x256 image and keeps every image", async () => {
		const ico = new Uint8Array(
			await readFile(join(tauriDir, "icons", "icon.ico"))
		);
		const out = largestFirst(ico);
		const images = (bytes: Uint8Array) => {
			const view = new DataView(bytes.buffer, bytes.byteOffset);
			return Array.from({ length: view.getUint16(4, true) }, (_, i) => {
				const at = 6 + 16 * i;
				const size = view.getUint32(at + 8, true);
				const offset = view.getUint32(at + 12, true);
				return {
					width: view.getUint8(at) || 256,
					data: Buffer.from(bytes.slice(offset, offset + size)).toString(
						"base64"
					),
				};
			});
		};
		const before = images(ico);
		const after = images(out);
		expect(after[0]?.width).toBe(256);
		expect(after.length).toBe(before.length);
		expect(after.map((i) => i.data).sort()).toEqual(
			before.map((i) => i.data).sort()
		);
	});
});
