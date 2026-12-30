/**
 * A page longer than the window prints in full, without the sidebar and the top
 * bar (jiaweing/ground#29), in every sidebar style and in the desktop window.
 * Needs the static export in apps/web/out and Google Chrome.
 * Usage: bun scripts/checks/print.ts
 */
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { spawn } from "bun";
import { importPage, LONG_MD, type Variant } from "../shots/scenes";

const ROOT = join(import.meta.dir, "../..");
const PORT = "4175";
/** The sheets of the PDF. `/Type /Pages` is the list of them. */
const SHEET = /\/Type\s*\/Page\b/g;
const VARIANT: Variant = {
	height: 900,
	mobile: false,
	name: "1440-light",
	scheme: "light",
	width: 1440,
};
const CASES = [
	{ framed: false, style: "standard" },
	{ framed: true, style: "inset" },
	{ framed: true, style: "floating" },
];

const server = spawn(
	["bun", "scripts/shots/serve.ts", "apps/web/out", PORT],
	{ cwd: ROOT, stderr: "inherit", stdout: "pipe" }
);
// Its first line says that it listens.
await server.stdout.getReader().read();
const browser = await chromium.launch({ channel: "chrome" });
try {
	const page = await browser.newPage({
		viewport: { height: VARIANT.height, width: VARIANT.width },
	});
	await page.goto(`http://127.0.0.1:${PORT}`);
	await importPage(page, VARIANT, {
		markdown: LONG_MD,
		name: "Field notes",
		text: "Day 12",
	});
	// The end of a long page comes in while the browser is idle.
	await page.waitForFunction(
		() => !document.querySelector('[data-slot="page-rest"]')
	);
	for (const { framed, style } of CASES) {
		await page.evaluate(
			(next) => {
				localStorage.setItem("ground:sidebar-style", next.style);
				window.dispatchEvent(new Event("ground:sidebar-style"));
				if (next.framed) {
					document.documentElement.dataset.window = "controls";
				}
			},
			{ framed, style }
		);
		await page.locator(`[data-sidebar-style="${style}"]`).waitFor();

		await page.emulateMedia({ media: "print" });
		const problem = await page.evaluate(() => {
			const shown = ["sidebar", "bar-veil", "page-column"].filter((slot) => {
				const box = document.querySelector(`[data-slot="${slot}"]`);
				const part = slot === "page-column" ? box?.querySelector("header") : box;
				return part && part.getClientRects().length > 0;
			});
			if (shown.length > 0) {
				return `these parts are still on paper: ${shown.join(", ")}`;
			}
			const text = document.querySelector('[aria-label="Page content"]');
			const end = text?.getBoundingClientRect().bottom ?? 0;
			const frame = document
				.querySelector("[data-sidebar-style]")
				?.getBoundingClientRect().bottom;
			return end > window.innerHeight && frame && frame >= end - 1
				? null
				: `the page ends at ${end} px and its frame at ${frame} px`;
		});
		await page.emulateMedia({ media: null });
		if (problem) {
			throw new Error(`${style}: ${problem}`);
		}

		const pdf = await page.pdf({ format: "A4" });
		const sheets = pdf.toString("latin1").match(SHEET)?.length ?? 0;
		if (sheets < 3) {
			throw new Error(`${style}: a long page prints on ${sheets} sheets`);
		}
		console.log(`${style}: a long page prints on ${sheets} sheets`);
	}
} finally {
	await browser.close();
	server.kill();
}
