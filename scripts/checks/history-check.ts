/**
 * Back/Forward/reload, download button and toast-over-drawer checks, run by the gate.
 * bun scripts/checks/history-check.ts <app url> <docs url> <out dir>
 */
import { type BrowserContext, chromium, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

const APP = process.argv[2] ?? "http://127.0.0.1:4173/";
const DOCS = process.argv[3] ?? "http://127.0.0.1:4174/";
const out = process.argv[4] ?? "/src/shots-hd";
mkdirSync(out, { recursive: true });

const DB = `---
database:
  properties:
    - { id: title, name: Name, type: title }
    - id: st
      name: Status
      type: status
      options:
        - { id: s1, name: Not started, color: gray, group: todo }
        - { id: s2, name: Done, color: green, group: done }
    - { id: pg, name: Pages, type: number }
  views:
    - { id: v1, name: All, type: table }
---
Books to read.
`;

const SEED: Record<string, string> = {
	"Meeting notes.md": "## Monday\n\nTalked about the launch plan.\n\nSecond line of notes.\n",
	"Reading list.md": DB,
	"Reading list/Deep Work.md": "---\nStatus: Done\nPages: 296\n---\n",
	"Reading list/A Pattern Language.md": "---\nStatus: Not started\nPages: 1171\n---\n",
	"Reading list/Bird by Bird.md": "---\nStatus: Not started\nPages: 238\n---\n",
	"Recipes.md": "---\nicon: 🥟\ncover: green\n---\nPierogi, the good kind.\n",
	"Roadmap.md": "Where Ground goes next.\n\n## This month\n\n- [x] Sidebar hide and resize\n- [ ] Launch plan agreed\n",
	"Toggles.md": "Folded notes.\n\n> [!note]- More details\n> Inside the toggle.\n",
	"Travel.md": "Places to see.\n",
};

const log = (line: string) => process.stdout.write(`${line}\n`);
let failures = 0;
const check = (name: string, ok: boolean, detail: unknown = null) => {
	if (!ok) failures += 1;
	log(`${ok ? "OK  " : "FAIL"} ${name} ${JSON.stringify(detail)}`);
};

type Size = { name: string; width: number; height: number; touch: boolean };
const SIZES: Size[] = [
	{ height: 900, name: "desktop", touch: false, width: 1440 },
	{ height: 844, name: "phone", touch: true, width: 390 },
];

const browser = await chromium.launch();

async function app(ctx: BrowserContext, size: Size, scheme: string) {
	const tag = `${size.name}-${scheme}`;
	const page = await ctx.newPage();
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
	const press = async (loc: Locator) => {
		await loc.scrollIntoViewIfNeeded();
		if (size.touch) await loc.tap();
		else await loc.click();
	};
	const shot = (name: string) => page.screenshot({ path: `${out}/${name}-${tag}.png` });
	const closeAll = async () => {
		for (let i = 0; i < 3; i++) {
			await page.keyboard.press("Escape");
			await page.waitForTimeout(200);
		}
	};
	const step = async (name: string, fn: () => Promise<void>) => {
		try {
			await fn();
		} catch (error) {
			failures += 1;
			log(`STEP_FAIL ${name}-${tag}: ${String(error).split("\n").slice(0, 3).join(" | ")}`);
			await page.screenshot({ path: `${out}/fail-${name}-${tag}.png` }).catch(() => undefined);
		}
		await closeAll();
	};
	const openPages = async () => {
		const button = page.getByRole("button", { name: "Open pages" });
		if (await button.isVisible()) {
			await press(button);
			await page.waitForTimeout(450);
		}
	};
	const row = (title: string) =>
		page.locator("button[data-row-main]:visible > span.truncate", { hasText: new RegExp(`^${title}$`) }).first();
	const openPage = async (title: string) => {
		await openPages();
		await press(row(title));
		await page.waitForTimeout(800);
		await closeAll();
	};
	const title = () =>
		page.getByLabel("Page title").first().evaluate((el) => ((el as HTMLInputElement).value ?? el.textContent ?? "").trim() || (el.textContent ?? "").trim());
	const expectTitle = async (name: string, want: string) => {
		await page.waitForTimeout(900);
		const got = await title().catch((e) => `ERR ${String(e).slice(0, 80)}`);
		check(`${name}-${tag}`, got === want, { got, url: decodeURIComponent(new URL(page.url()).search), want });
	};
	const workspaceMenu = async () => {
		await openPages();
		await press(page.locator('[data-tauri-drag-region] button[aria-haspopup="menu"]:visible').filter({ hasText: /\S/ }).first());
		await page.waitForTimeout(350);
	};

	// Seed a workspace in the origin's private files.
	await page.goto(APP);
	await page.waitForTimeout(1500);
	await page.evaluate(async (files) => {
		const origin = await navigator.storage.getDirectory();
		const root = await origin.getDirectoryHandle("Ground", { create: true });
		for (const [path, text] of Object.entries(files)) {
			const parts = path.split("/");
			let dir = root;
			for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
			const file = await dir.getFileHandle(parts.at(-1) as string, { create: true });
			const w = await file.createWritable();
			await w.write(text);
			await w.close();
		}
	}, SEED);
	await page.reload();
	await page.getByLabel("Page title").first().waitFor({ timeout: 20000 });
	await page.waitForTimeout(800);

	await step("01-pages-back-forward", async () => {
		await openPage("Meeting notes");
		await expectTitle("01a-open-meeting", "Meeting notes");
		check(`01a-url-has-page-${tag}`, new URL(page.url()).searchParams.get("page")?.includes("Meeting notes") === true, page.url());
		await openPage("Recipes");
		await openPage("Travel");
		await expectTitle("01b-open-travel", "Travel");
		await page.goBack();
		await expectTitle("01c-back-recipes", "Recipes");
		await page.goBack();
		await expectTitle("01d-back-meeting", "Meeting notes");
		await page.goForward();
		await expectTitle("01e-forward-recipes", "Recipes");
		await page.reload();
		await page.getByLabel("Page title").first().waitFor({ timeout: 20000 });
		await expectTitle("01f-reload-recipes", "Recipes");
		await page.goForward();
		await expectTitle("01g-forward-after-reload-travel", "Travel");
		await page.goto(`${APP}?page=${encodeURIComponent("Roadmap.md")}`);
		await page.getByLabel("Page title").first().waitFor({ timeout: 20000 });
		await expectTitle("01h-deep-link-roadmap", "Roadmap");
	});

	await step("02-todo-and-toggle", async () => {
		await openPage("Roadmap");
		const todo = page.getByRole("checkbox").nth(1);
		await press(todo);
		await page.waitForTimeout(400);
		await openPage("Toggles");
		const expand = page.getByRole("button", { name: "Expand", exact: true }).first();
		await press(expand);
		await page.waitForTimeout(400);
		check(`02a-toggle-open-${tag}`, await page.getByText("Inside the toggle.").isVisible());
		await page.goBack();
		await expectTitle("02b-back-roadmap", "Roadmap");
		check(`02b-todo-kept-after-back-${tag}`, (await page.getByRole("checkbox").nth(1).getAttribute("aria-checked")) === "true");
		await page.goForward();
		await expectTitle("02c-forward-toggles", "Toggles");
		check(`02c-toggle-open-after-forward-${tag}`, await page.getByText("Inside the toggle.").isVisible());
		await page.reload();
		await page.getByLabel("Page title").first().waitFor({ timeout: 20000 });
		await page.waitForTimeout(900);
		check(`02d-toggle-open-after-reload-${tag}`, await page.getByText("Inside the toggle.").isVisible());
		await page.goBack();
		await page.waitForTimeout(900);
		check(`02e-todo-kept-after-reload-back-${tag}`, (await page.getByRole("checkbox").nth(1).getAttribute("aria-checked")) === "true");
	});

	await step("03-grid-view", async () => {
		await openPage("Reading list");
		const header = (name: string) => page.locator('[role="columnheader"]:visible').filter({ hasText: name }).first();
		await press(header("Pages").locator("button").first());
		await press(page.getByRole("menuitemcheckbox", { name: /Sort descending/ }));
		await page.waitForTimeout(300);
		await closeAll();
		await press(header("Status").locator("button").first());
		await press(page.getByRole("menuitem", { name: /Hide column/ }));
		await page.waitForTimeout(300);
		await closeAll();
		const rows = () =>
			page.locator('[role="row"]:visible').evaluateAll((list) =>
				list.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()).filter((t) => /\d/.test(t)).map((t) => t.slice(0, 24))
			);
		const before = await rows();
		const statusShown = async () => (await page.locator('[role="columnheader"]:visible').filter({ hasText: "Status" }).count()) > 0;
		check(`03a-sorted-and-hidden-${tag}`, before[0]?.includes("Pattern") === true && !(await statusShown()), before);
		await shot("03-grid-sorted");
		await openPage("Travel");
		await page.goBack();
		await page.waitForTimeout(900);
		const back = await rows();
		check(`03b-grid-kept-after-back-${tag}`, JSON.stringify(back) === JSON.stringify(before) && !(await statusShown()), back);
		await page.reload();
		await page.getByLabel("Page title").first().waitFor({ timeout: 20000 });
		await page.waitForTimeout(900);
		const reloaded = await rows();
		check(`03c-grid-kept-after-reload-${tag}`, JSON.stringify(reloaded) === JSON.stringify(before) && !(await statusShown()), reloaded);
		await shot("03-grid-after-reload");
	});

	await step("04-settings-section", async () => {
		await workspaceMenu();
		await press(page.getByRole("menuitem", { name: /^Settings/ }));
		await page.waitForTimeout(450);
		const nav = page.locator('[role="dialog"] nav[aria-label="Settings sections"]:visible').first();
		await press(nav.getByRole("button", { name: "AI", exact: true }));
		await page.waitForTimeout(300);
		await closeAll();
		await page.reload();
		await page.getByLabel("Page title").first().waitFor({ timeout: 20000 });
		await workspaceMenu();
		await press(page.getByRole("menuitem", { name: /^Settings/ }));
		await page.waitForTimeout(450);
		if (size.name === "desktop") {
			const current = await page.locator('[role="dialog"] nav[aria-label="Settings sections"] button[aria-current="page"]:visible').textContent();
			check(`04-settings-reopens-on-ai-${tag}`, current?.trim() === "AI", current);
		} else {
			const saved = await page.evaluate(() => localStorage.getItem("ground:settings-section"));
			check(`04-settings-section-saved-${tag}`, saved === "ai", saved);
		}
		await shot("04-settings-reopened");
	});

	await step("05-ask-scope", async () => {
		await openPage("Meeting notes");
		await press(page.locator('button[aria-label="Ask AI"]:visible').first());
		await page.waitForTimeout(450);
		const scope = page.getByRole("button", { name: /^(All pages|This page)$/ }).first();
		const first = (await scope.textContent())?.trim();
		await press(scope);
		const flipped = (await scope.textContent())?.trim();
		await closeAll();
		await page.reload();
		await page.getByLabel("Page title").first().waitFor({ timeout: 20000 });
		await press(page.locator('button[aria-label="Ask AI"]:visible').first());
		await page.waitForTimeout(450);
		const after = (await page.getByRole("button", { name: /^(All pages|This page)$/ }).first().textContent())?.trim();
		check(`05-ask-scope-kept-after-reload-${tag}`, first !== flipped && after === flipped, { after, first, flipped });
	});

	await step("06-export-button", async () => {
		await workspaceMenu();
		await press(page.getByRole("menuitem", { name: /^Export/ }).first());
		await page.waitForTimeout(500);
		await shot("06a-export-idle");
		log("MEASURE export-dialog-" + tag + " " + JSON.stringify(await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); const r = d ? d.getBoundingClientRect() : null; const b = [...(d?.querySelectorAll("button") ?? [])].find((x) => /^Export/.test(x.textContent ?? "")); const br = b ? b.getBoundingClientRect() : null; return { dlgTop: r?.top, dlgH: r?.height, vh: innerHeight, pct: r ? Math.round((r.height / innerHeight) * 100) : null, btnBottom: br?.bottom, scrollW: document.documentElement.scrollWidth, vw: innerWidth }; })));
		// Record every label, percentage and progress value the button shows.
		await page.evaluate(() => {
			const seen: string[] = [];
			(window as unknown as { __seen: string[] }).__seen = seen;
			const dialog = document.querySelector('[role="dialog"]');
			if (!dialog) return;
			new MutationObserver(() => {
				const bar = dialog.querySelector('[role="progressbar"]');
				const button = [...dialog.querySelectorAll("button")].find((b) => /Export|Exporting|Exported/.test(b.textContent ?? "") || b.getAttribute("aria-label") === "Exported");
				seen.push(`${bar?.getAttribute("aria-valuenow") ?? "-"}|${(button?.textContent ?? "").replace(/\s+/g, " ").slice(0, 40)}`);
			}).observe(dialog, { attributes: true, characterData: true, childList: true, subtree: true });
		});
		const button = page.locator('[role="dialog"]').getByRole("button", { name: "Export", exact: true }).first();
		const download = page.waitForEvent("download", { timeout: 15000 });
		await press(button);
		await page.waitForTimeout(120);
		await shot("06b-export-working");
		const file = await download;
		await page.waitForTimeout(250);
		await shot("06c-export-done");
		// A toast must never cover the drawer's actions: no button in the open dialog
		// may overlap a toast, and the toast must be what the eye sees above them.
		const covered = () =>
			page.evaluate(() => {
				const dialog = document.querySelector('[role="dialog"]');
				const toasts = [...document.querySelectorAll("[data-sonner-toast]")].map((t) => t.getBoundingClientRect());
				const hits: string[] = [];
				for (const b of dialog?.querySelectorAll("button") ?? []) {
					const r = b.getBoundingClientRect();
					if (r.width === 0 || r.height === 0) continue;
					const label = (b.getAttribute("aria-label") ?? b.textContent ?? "").trim().slice(0, 20);
					const overlap = toasts.some((t) => r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top);
					const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
					if (overlap || (top && !b.contains(top) && top.closest("[data-sonner-toast]"))) hits.push(label);
				}
				return { hits, toasts: toasts.length, toastBottom: toasts.length ? Math.max(...toasts.map((t) => t.bottom)) : null, dialogTop: dialog?.getBoundingClientRect().top ?? null };
			});
		const early = await covered();
		check(`06-toast-shown-${tag}`, early.toasts > 0, early);
		check(`06-toast-covers-no-button-${tag}`, early.hits.length === 0, early);
		if (size.touch && early.toastBottom !== null && early.dialogTop !== null) {
			check(`06-toast-above-drawer-${tag}`, early.toastBottom <= early.dialogTop + 1, early);
		}
		await page.waitForTimeout(400);
		const late = await covered();
		check(`06-toast-covers-no-button-later-${tag}`, late.hits.length === 0, late);
		const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen ?? []);
		const values = [...new Set(seen.map((s) => s.split("|")[0]).filter((v) => v !== "-"))];
		const exported = seen.some((s) => s.includes("Exported"));
		check(`06-export-downloads-${tag}`, /\.zip$|\.md$/.test(file.suggestedFilename()), file.suggestedFilename());
		check(`06-export-progress-then-exported-${tag}`, exported, { values: values.slice(0, 12) });
		await page.waitForTimeout(1500);
	});

	check(`app-no-page-errors-${tag}`, errors.length === 0, errors);
	await page.close();
}

async function docs(ctx: BrowserContext, size: Size, scheme: string) {
	const tag = `${size.name}-${scheme}`;
	const page = await ctx.newPage();
	const errors: string[] = [];
	page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
	// Installers and CLI files: answer with a tiny attachment so nothing big is fetched.
	await page.route(/https:\/\/github\.com\/jiaweing\/ground\/releases\/.*download\//, (route) =>
		route.fulfill({
			body: "test",
			headers: { "content-disposition": `attachment; filename="${route.request().url().split("/").at(-1)}"`, "content-type": "application/octet-stream" },
			status: 200,
		})
	);
	const press = async (loc: Locator) => {
		await loc.scrollIntoViewIfNeeded();
		if (size.touch) await loc.tap();
		else await loc.click();
	};
	const step = async (name: string, fn: () => Promise<void>) => {
		try {
			await fn();
		} catch (error) {
			failures += 1;
			log(`STEP_FAIL ${name}-${tag}: ${String(error).split("\n").slice(0, 3).join(" | ")}`);
			await page.screenshot({ path: `${out}/fail-${name}-${tag}.png` }).catch(() => undefined);
		}
	};
	const tryDownload = async (name: string, list: Locator, label: string) => {
		const buttons = list.getByRole("button");
		const count = await buttons.count();
		await list.scrollIntoViewIfNeeded();
		await page.waitForTimeout(300);
		await list.screenshot({ path: `${out}/${name}-idle-${tag}.png` });
		await page.screenshot({ path: `${out}/${name}-page-${tag}.png` });
		const first = buttons.first();
		const download = page.waitForEvent("download", { timeout: 15000 });
		await press(first);
		const file = await download;
		await page.waitForTimeout(700);
		const text = (await list.locator("li").first().textContent()) ?? "";
		check(`${name}-download-${tag}`, file.suggestedFilename().length > 0, { count, file: file.suggestedFilename(), label });
		check(`${name}-started-no-percent-${tag}`, text.includes("Download started") && !/%/.test(text), text.slice(0, 120));
		await list.screenshot({ path: `${out}/${name}-started-${tag}.png` });
		return count;
	};

	await step("20-docs-app-downloads", async () => {
		await page.goto(`${DOCS}docs`);
		await page.waitForTimeout(1200);
		const list = page.locator("ul.not-prose").filter({ hasText: "Android" }).first();
		const count = await tryDownload("20-docs-app-downloads", list, "installer");
		check(`20-docs-five-installers-${tag}`, count === 5, count);
	});

	await step("21-docs-cli-downloads", async () => {
		await page.goto(`${DOCS}docs/agents`);
		await page.waitForTimeout(1200);
		const list = page.locator("ul.not-prose").filter({ hasText: "ground-linux-x64" }).first();
		const count = await tryDownload("21-docs-cli-downloads", list, "cli");
		check(`21-docs-five-cli-${tag}`, count === 5, count);
	});

	await step("22-docs-back-forward", async () => {
		await page.goto(`${DOCS}docs`);
		await page.waitForTimeout(1000);
		const link = page.locator('a[href$="/docs/agents"]:visible').first();
		if (await link.count()) await press(link);
		else await page.goto(`${DOCS}docs/agents`);
		await page.waitForURL(/\/docs\/agents/);
		await page.waitForTimeout(600);
		const anchor = page.locator('a[href="#install"]:visible').first();
		if (await anchor.count()) {
			await press(anchor);
			await page.waitForTimeout(500);
			check(`22a-anchor-hash-${tag}`, page.url().endsWith("#install"), page.url());
			await page.goBack();
			await page.waitForTimeout(500);
			check(`22b-back-drops-hash-${tag}`, !page.url().includes("#install") && page.url().includes("/docs/agents"), page.url());
			await page.goForward();
			await page.waitForTimeout(500);
			check(`22c-forward-hash-${tag}`, page.url().endsWith("#install"), page.url());
			await page.goBack();
			await page.waitForTimeout(400);
		} else log(`skip 22a-anchor-${tag}: no visible TOC link at this size`);
		await page.goBack();
		await page.waitForTimeout(800);
		check(`22d-back-to-index-${tag}`, /\/docs\/?$/.test(new URL(page.url()).pathname), page.url());
		await page.goForward();
		await page.waitForTimeout(800);
		const h1 = (await page.locator("h1").first().textContent())?.trim();
		check(`22e-forward-to-agents-${tag}`, page.url().includes("/docs/agents") && Boolean(h1), { h1, url: page.url() });
		const toggle = page.locator('button[aria-label="Toggle Theme"]:visible, button[data-theme-toggle]:visible').first();
		if (await toggle.count()) {
			const before = await page.evaluate(() => document.documentElement.classList.contains("dark"));
			await press(toggle);
			await page.waitForTimeout(300);
			const flipped = await page.evaluate(() => document.documentElement.classList.contains("dark"));
			await page.goBack();
			await page.waitForTimeout(600);
			await page.reload();
			await page.waitForTimeout(800);
			const kept = await page.evaluate(() => document.documentElement.classList.contains("dark"));
			check(`22f-theme-kept-after-back-reload-${tag}`, flipped !== before && kept === flipped, { before, flipped, kept });
			await page.evaluate(() => localStorage.removeItem("theme"));
		} else log(`skip 22f-theme-${tag}: no visible theme toggle`);
	});

	check(`docs-no-page-errors-${tag}`, errors.length === 0, errors);
	await page.close();
}

// The release has the files the installer buttons look for.
try {
	const release = (await (await fetch("https://api.github.com/repos/jiaweing/ground/releases/latest")).json()) as { assets: { name: string }[]; tag_name: string };
	const names = release.assets.map((a) => a.name);
	for (const pattern of [/_x64-setup\.exe$/, /_universal\.dmg$/, /_amd64\.AppImage$/, /_amd64\.deb$/, /_android\.apk$/, /^ground-windows-x64\.exe$/, /^ground-macos-arm64$/, /^ground-macos-x64$/, /^ground-linux-x64$/, /^ground-linux-arm64$/]) {
		check(`10-release-has-${pattern.source}`, names.some((n) => pattern.test(n)), release.tag_name);
	}
} catch (error) {
	log(`skip 10-release: ${String(error).slice(0, 120)}`);
}

for (const size of SIZES) {
	for (const scheme of ["light", "dark"] as const) {
		const ctx = await browser.newContext({
			acceptDownloads: true,
			colorScheme: scheme,
			deviceScaleFactor: size.name === "desktop" ? 1 : 2,
			hasTouch: size.touch,
			isMobile: size.touch,
			viewport: { height: size.height, width: size.width },
		});
		ctx.setDefaultTimeout(8000);
		try {
			await app(ctx, size, scheme);
		} catch (error) {
			failures += 1;
			log(`RUN_FAIL ${size.name}-${scheme}: ${String(error).split("\n")[0]}`);
		}
		try {
			await docs(ctx, size, scheme);
		} catch (error) {
			failures += 1;
			log(`DOCS_FAIL ${size.name}-${scheme}: ${String(error).split("\n")[0]}`);
		}
		await ctx.close();
	}
}

await browser.close();
log(failures === 0 ? "CHECK_OK" : `CHECK_FAIL ${failures}`);
