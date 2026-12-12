/**
 * Capture app scenes with Playwright Chromium at 1440x900 and 390x844, light and dark.
 * Each PNG is printed as base64 between marker lines so `pull.sh` can decode it from the job log.
 * Usage: bun scripts/shots/shoot.ts --base http://127.0.0.1:4173 --scenes all|name,name
 * Add `--site docs` to shoot the docs site (apps/fumadocs) instead of the app.
 */
import { type BrowserContext, chromium } from "@playwright/test";
import { argv } from "bun";
import {
	SCENES as APP_SCENES,
	DOCS_SCENES,
	type Scene,
	type SeedResult,
	seedWorkspace,
	type Variant,
} from "./scenes";

const VARIANTS: Variant[] = [
	{
		height: 900,
		mobile: false,
		name: "1440-light",
		scheme: "light",
		width: 1440,
	},
	{
		height: 900,
		mobile: false,
		name: "1440-dark",
		scheme: "dark",
		width: 1440,
	},
	{ height: 844, mobile: true, name: "390-light", scheme: "light", width: 390 },
	{ height: 844, mobile: true, name: "390-dark", scheme: "dark", width: 390 },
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

const browser = await chromium.launch();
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

async function shoot(scene: Scene, variant: Variant): Promise<void> {
	const context = await browser.newContext({
		colorScheme: variant.scheme,
		deviceScaleFactor: variant.mobile ? 2 : 1,
		hasTouch: variant.mobile,
		isMobile: variant.mobile,
		storageState: scene.fresh ? undefined : seedState,
		viewport: { height: variant.height, width: variant.width },
	});
	const page = await context.newPage();
	const shotName = `${scene.name}-${variant.name}`;
	try {
		await page.goto(new URL(scene.path?.(seed) ?? "/", base).href);
		await scene.act?.(page, { seed, variant });
		await page.waitForTimeout(300);
		emit(shotName, await page.screenshot());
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
const jobs = selected.flatMap((scene) =>
	VARIANTS.filter(
		(variant) => !scene.only || (scene.only === "phone") === variant.mobile
	).map((variant) => () => shoot(scene, variant))
);
await jobs.reduce<Promise<void>>(
	(previous, job) => previous.then(job),
	Promise.resolve()
);

await browser.close();
if (failures > 0) {
	process.stdout.write(`${failures} shots failed
`);
	process.exit(1);
}
