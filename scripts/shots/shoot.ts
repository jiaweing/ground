/**
 * Capture app scenes with Playwright Chromium at 1440x900 (or SHOTS_DESKTOP, e.g. 1600x1000)
 * and 390x844, light and dark, and the scenes that ask for it on an 820x1180 iPad.
 * Each PNG is printed as base64 between marker lines so `pull.sh` can decode it from the job log.
 * Usage: bun scripts/shots/shoot.ts --base http://127.0.0.1:4173 --scenes all|name,name
 * Add `--part 2/4` to take the second of four shares, so jobs can run side by side.
 * Add `--site docs` to shoot the docs site (apps/fumadocs) instead of the app.
 */
import { type BrowserContext, chromium } from "@playwright/test";
import { argv, env } from "bun";
import {
	SCENES as APP_SCENES,
	DOCS_SCENES,
	type Scene,
	type SeedResult,
	seedWorkspace,
	type Variant,
} from "./scenes";

/** `SHOTS_DESKTOP=1600x1000` shoots the desktop variants at another size; 1440x900 by default. */
const DESKTOP_SIZE = /^(\d{3,4})x(\d{3,4})$/;
const desktopSize = DESKTOP_SIZE.exec(env.SHOTS_DESKTOP ?? "1440x900");
if (!desktopSize) {
	throw new Error(
		`SHOTS_DESKTOP should look like 1600x1000, not "${env.SHOTS_DESKTOP}"`
	);
}
const desktopWidth = Number(desktopSize[1]);
const desktopHeight = Number(desktopSize[2]);

const VARIANTS: Variant[] = [
	{
		height: desktopHeight,
		mobile: false,
		name: `${desktopWidth}-light`,
		scheme: "light",
		width: desktopWidth,
	},
	{
		height: desktopHeight,
		mobile: false,
		name: `${desktopWidth}-dark`,
		scheme: "dark",
		width: desktopWidth,
	},
	{ height: 844, mobile: true, name: "390-light", scheme: "light", width: 390 },
	{ height: 844, mobile: true, name: "390-dark", scheme: "dark", width: 390 },
	{
		height: 1180,
		mobile: false,
		name: "820-light",
		scheme: "light",
		tablet: true,
		width: 820,
	},
	{
		height: 1180,
		mobile: false,
		name: "820-dark",
		scheme: "dark",
		tablet: true,
		width: 820,
	},
];
const LINE = 76;

function readArg(name: string, fallback: string): string {
	const index = argv.indexOf(name);
	return index >= 0 ? (argv[index + 1] ?? fallback) : fallback;
}

function emit(name: string, png: Buffer): void {
	const data = png.toString("base64");
	const lines: string[] = [`@@SHOT-BEGIN ${name}.png`];
	for (let i = 0; i < data.length; i += LINE) {
		lines.push(data.slice(i, i + LINE));
	}
	lines.push(`@@SHOT-END ${name}.png`);
	process.stdout.write(`${lines.join("\n")}\n`);
}

const base = readArg("--base", "http://127.0.0.1:4173");
const wanted = readArg("--scenes", "all");
const SCENES = readArg("--site", "app") === "docs" ? DOCS_SCENES : APP_SCENES;
const names = wanted.split(",").map((name) => name.trim());
const selected =
	wanted === "all"
		? SCENES
		: SCENES.filter((scene) => names.includes(scene.name));
if (selected.length === 0) {
	throw new Error(
		`No scene matches "${wanted}". Scenes: ${SCENES.map((s) => s.name).join(", ")}`
	);
}

// The map view draws with WebGL, which a runner has no graphics card for.
const browser = await chromium.launch({
	args: ["--enable-unsafe-swiftshader"],
});
type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
let seedState: StorageState | undefined;
let seed: SeedResult | undefined;

if (selected.some((scene) => !scene.fresh)) {
	const context = await browser.newContext({
		viewport: { height: 900, width: 1440 },
	});
	const page = await context.newPage();
	await page.goto(base);
	seed = await seedWorkspace(page);
	seedState = await context.storageState({ indexedDB: true });
	await context.close();
}

let failures = 0;
let heavyTotal = 0;
// The spec caps every weight at medium, so each scene also lists the text
// that is drawn heavier than that.
const MAX_WEIGHT = 500;

function heavyText(max: number): string[] {
	const found: string[] = [];
	const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const text = node.textContent?.trim();
		const parent = node.parentElement;
		if (!(text && parent) || parent.getClientRects().length === 0) {
			continue;
		}
		const weight = Number(getComputedStyle(parent).fontWeight);
		if (weight > max) {
			found.push(
				`${weight} <${parent.tagName.toLowerCase()}> ${text.slice(0, 40)}`
			);
		}
	}
	return found;
}

/** How far each open phone drawer could be pushed sideways, in px. */
const sidewaysRoom = (): number[] =>
	[
		...document.querySelectorAll<HTMLElement>('[data-phone-drawer~="panel"]'),
	]
		.filter((panel) => panel.getClientRects().length > 0)
		.map((panel) => panel.scrollWidth - panel.clientWidth)
		.filter((room) => room > 0);

async function shoot(scene: Scene, variant: Variant): Promise<void> {
	const touch = variant.mobile || variant.tablet === true;
	const context = await browser.newContext({
		colorScheme: variant.scheme,
		deviceScaleFactor: touch ? 2 : 1,
		hasTouch: touch,
		isMobile: touch,
		storageState: scene.fresh ? undefined : seedState,
		viewport: { height: variant.height, width: variant.width },
	});
	const page = await context.newPage();
	const shotName = `${scene.name}-${variant.name}`;
	try {
		await page.goto(new URL(scene.path?.(seed) ?? "/", base).href);
		await scene.act?.(page, {
			seed,
			shot: async (name) => {
				await page.waitForTimeout(100);
				emit(`${scene.name}-${name}-${variant.name}`, await page.screenshot());
			},
			variant,
		});
		await page.waitForTimeout(300);
		const sideways = variant.mobile ? await page.evaluate(sidewaysRoom) : [];
		if (sideways.length > 0) {
			throw new Error(`A drawer scrolls ${sideways.join(", ")}px sideways`);
		}
		emit(shotName, await page.screenshot());
		const heavy = await page.evaluate(heavyText, MAX_WEIGHT);
		heavyTotal += heavy.length;
		process.stdout.write(
			`weight ${shotName} over-${MAX_WEIGHT}=${heavy.length} ${heavy.slice(0, 8).join(" | ")}
`
		);
		process.stdout.write(`shot ${shotName}
`);
	} catch (error) {
		failures += 1;
		process.stdout.write(`shot ${shotName} FAILED ${String(error)}
`);
		// The screen at the moment of failure says more than the timeout does.
		const png = await page.screenshot().catch(() => null);
		if (png) {
			emit(`${shotName}-FAILED`, png);
		}
	} finally {
		await context.close();
	}
}

// One browser context at a time keeps memory flat on the build VM.
const [part = 1, parts = 1] = readArg("--part", "1/1").split("/").map(Number);
const jobs = selected
	.flatMap((scene) =>
		VARIANTS.filter((variant) =>
			variant.tablet
				? scene.tablet
				: !scene.only || (scene.only === "phone") === variant.mobile
		).map((variant) => () => shoot(scene, variant))
	)
	.filter((_, index) => index % parts === part - 1);
await jobs.reduce<Promise<void>>(
	(previous, job) => previous.then(job),
	Promise.resolve()
);

await browser.close();
process.stdout.write(`weight total over-${MAX_WEIGHT}=${heavyTotal}
`);
if (failures > 0) {
	process.stdout.write(`${failures} shots failed
`);
	process.exit(1);
}
