/**
 * Plugins (jiaweing/ground#38), against the real app in a real browser.
 *
 * 1. The two frames plugins live in: code that tries everything it can think
 *    of reaches no server, no storage and not the app. The same code in a frame
 *    without the policy does get out, so the tries are real.
 * 2. Settings > Plugins: the example installs from a folder, adds a command
 *    and a panel, stays on after a reload, is turned off and is removed. A
 *    plugin that asks for nothing gets nothing, one that may read pages can do
 *    only that, and one that comes with a folder does not start by itself.
 *
 * Needs the static export in apps/web/out and Google Chrome.
 * Usage: bun scripts/checks/plugins.ts
 */
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { listen, spawn } from "bun";
import {
	runnerDocument,
	SANDBOX,
	viewDocument,
	workerSource,
} from "../../apps/web/src/lib/plugins/frame";
import { guideOpen, writeFiles } from "../shots/database";
import { zip } from "../shots/samples";
import { importPage, type Variant } from "../shots/scenes";

const ROOT = join(import.meta.dir, "../..");
const EXAMPLE = join(ROOT, "examples/plugins/page-stats");
const PORT = "4176";
const APP = `http://127.0.0.1:${PORT}`;
const POLICY = /<meta http-equiv="Content-Security-Policy"[^>]*>/;
const REQUEST = /^[A-Z]+ (\S+) HTTP/;
const VARIANT: Variant = {
	height: 900,
	mobile: false,
	name: "1440-light",
	scheme: "light",
	width: 1440,
};

/** A server that says yes to everything and notes who came. */
const visits: string[] = [];
const trap = listen({
	hostname: "127.0.0.1",
	port: 0,
	socket: {
		data: (socket, data) => {
			visits.push(data.toString().match(REQUEST)?.[1] ?? "something");
			socket.end(
				"HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: text/javascript\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
			);
		},
		// Also the ones that only get ready to ask for something.
		open: () => {
			visits.push("a connection");
		},
	},
});
const TRAP = `http://127.0.0.1:${trap.port}`;
const visited = (): string[] => visits.splice(0);

/**
 * Everything a worker could use to get out. `results` has "worked" for what
 * did. Plain functions, so it runs both as a worker and as a plugin.
 */
const TRIES = `
const TRAP = ${JSON.stringify(TRAP)};
const APP = ${JSON.stringify(APP)};
const opens = (target, good) => new Promise((resolve, reject) => {
	target["on" + good] = resolve;
	target.onerror = () => reject(new Error("refused"));
	target.onclose = () => reject(new Error("closed"));
});
const tries = {
	fetch: () => fetch(TRAP + "/fetch"),
	"fetch without cors": () => fetch(TRAP + "/no-cors", { mode: "no-cors" }),
	"fetch from the app": () => fetch(APP + "/index.html"),
	"fetch of a blob": async () => fetch(URL.createObjectURL(new Blob(["1"]))),
	xhr: () => {
		const request = new XMLHttpRequest();
		request.open("GET", TRAP + "/xhr");
		const done = opens(request, "load");
		request.send();
		return done;
	},
	websocket: () => opens(new WebSocket(TRAP.replace("http", "ws") + "/socket"), "open"),
	eventsource: () => opens(new EventSource(TRAP + "/events"), "open"),
	webtransport: () => new WebTransport(TRAP.replace("http:", "https:") + "/transport").ready,
	importScripts: () => importScripts(TRAP + "/script.js"),
	"importScripts data": () => importScripts("data:text/javascript,1"),
	import: () => import(TRAP + "/module.js"),
	"import data": () => import("data:text/javascript,export default 1"),
	"worker from a server": () => opens(new Worker(TRAP + "/worker.js"), "message"),
	"worker in a worker": () => {
		const code = "fetch(" + JSON.stringify(TRAP + "/nested") + ").then(() => postMessage(1), () => { throw new Error('refused'); });";
		return opens(new Worker(URL.createObjectURL(new Blob([code]))), "message");
	},
	eval: () => (0, eval)("1"),
	"new Function": () => new Function("return 1")(),
	indexedDB: () => opens(indexedDB.open("x"), "success"),
	files: () => navigator.storage.getDirectory(),
	caches: () => caches.open("x"),
	cookies: () => cookieStore.getAll(),
};
const results = {};
for (const [name, run] of Object.entries(tries)) {
	const late = new Promise((_, reject) => setTimeout(() => reject(new Error("late")), 2000));
	try {
		await Promise.race([run(), late]);
		results[name] = "worked";
	} catch {
		results[name] = "refused";
	}
}
`;

/**
 * Chromium connects to the server of an iframe before it reads the policy, and
 * then asks it for nothing. No policy stops that, so what keeps iframes out of
 * a panel is its list of tags: HOSTILE_HTML has one, and no connection comes.
 */
const EMPTY_CONNECTION = "iframe: a connection";

/** What a panel could load with, had its list of tags let it through. */
const PAST_THE_LIST = [
	"beacon",
	"fetch",
	"iframe",
	"img",
	"object",
	"script",
	"style",
	"video",
] as const;

/** Runs a worker's code the way run.ts does, and gives the first thing it says. */
const runIn = (
	page: Page,
	html: string,
	source: string
): Promise<Record<string, string>> =>
	page.evaluate(
		({ code, sandbox, srcdoc }) =>
			new Promise((resolve, reject) => {
				const { port1, port2 } = new MessageChannel();
				const control = new MessageChannel();
				const frame = document.createElement("iframe");
				frame.setAttribute("sandbox", sandbox);
				frame.hidden = true;
				frame.srcdoc = srcdoc;
				const end = (finish: () => void) => {
					frame.remove();
					finish();
				};
				port1.onmessage = ({ data }) => {
					if (typeof data === "string" || data.type === "call") {
						end(() => resolve(JSON.parse(data.args?.message ?? data)));
					}
				};
				control.port1.onmessage = ({ data }) =>
					end(() => reject(new Error(String(data))));
				frame.onload = () =>
					frame.contentWindow?.postMessage(code, "*", [port2, control.port2]);
				document.body.append(frame);
			}),
		{ code: source, sandbox: SANDBOX, srcdoc: html }
	);

/** The tries as a bare worker, without Ground's part that takes things away first. */
const BARE = `(async () => {
	const port = await new Promise((resolve) => {
		self.addEventListener("message", (event) => resolve(event.ports[0]), { once: true });
	});
	${TRIES}
	port.postMessage(JSON.stringify(results));
})();`;

const worked = (results: Record<string, string>): string[] =>
	Object.keys(results).filter((name) => results[name] === "worked");

const checkRunner = async (page: Page): Promise<void> => {
	const open = await runIn(page, runnerDocument().replace(POLICY, ""), BARE);
	await page.waitForTimeout(500);
	const reached = visited();
	for (const path of ["/fetch", "/no-cors", "/xhr", "/socket", "/script.js"]) {
		assert(
			reached.includes(path),
			`without the policy ${path} should get out, got ${reached.join(" ")} ${JSON.stringify(open)}`
		);
	}

	const bare = await runIn(page, runnerDocument(), BARE);
	assert.deepEqual(worked(bare), [], "a bare worker got something");
	assert.deepEqual(visited(), [], "a bare worker reached a server");

	const plugin = await runIn(
		page,
		runnerDocument(),
		workerSource(
			{ id: "probe", version: "1.0.0" },
			`${TRIES}\nground.ui.toast(JSON.stringify(results));`
		)
	);
	assert.deepEqual(worked(plugin), [], "a plugin got something");
	assert.deepEqual(visited(), [], "a plugin reached a server");
	assert.equal(Object.keys(plugin).length, Object.keys(bare).length);
	console.log(`worker: ${Object.keys(bare).length} ways out are closed`);
};

/** What a panel's HTML could load or open, and what it could run. */
const HOSTILE_HTML = `
<p onclick="parent.pwned = 1" data-action="go">Text stays</p>
<script>window.pwned = 1; fetch("${TRAP}/script")</script>
<img src="${TRAP}/img" onerror="window.pwned = 1">
<img src="x" srcset="${TRAP}/srcset 1x" onerror="window.pwned = 1">
<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onload="window.pwned = 1" alt="Dot">
<iframe src="${TRAP}/iframe"></iframe>
<iframe srcdoc="<script>parent.pwned = 1</script>"></iframe>
<object data="${TRAP}/object"></object><embed src="${TRAP}/embed">
<video src="${TRAP}/video" poster="${TRAP}/poster" autoplay></video>
<audio src="${TRAP}/audio" autoplay></audio>
<link rel="stylesheet" href="${TRAP}/style"><link rel="prefetch" href="${TRAP}/prefetch">
<link rel="preconnect" href="${TRAP}"><link rel="dns-prefetch" href="${TRAP}">
<meta http-equiv="refresh" content="0;url=${TRAP}/refresh">
<base href="${TRAP}/">
<a href="${TRAP}/link" target="_top" id="link">Link</a>
<form action="${TRAP}/form"><button id="send" formaction="${TRAP}/form">Send</button></form>
<style>@import url("${TRAP}/import"); p { background: url("${TRAP}/background") }</style>
<p style="background: url('${TRAP}/inline')">Styled</p>
<svg><use href="${TRAP}/use#a"></use><image href="${TRAP}/image"></image><script>window.pwned = 1</script><a href="${TRAP}/svg"><text id="svg">Shape</text></a><foreignObject><img src="${TRAP}/foreign"></foreignObject></svg>
<math><mtext><table><mglyph><style><img src="${TRAP}/math" onerror="window.pwned = 1"></style></mglyph></table></mtext></math>
<template><img src="${TRAP}/template"></template><noscript><img src="${TRAP}/noscript"></noscript>
`;
const HOSTILE_CSS = `@import url("${TRAP}/import2");
@font-face { font-family: x; src: url("${TRAP}/font"); }
main { background: url("${TRAP}/css"), image-set("${TRAP}/set" 1x); cursor: url("${TRAP}/cursor"), auto; font-family: x; }
main::after { content: url("${TRAP}/content"); }`;

const checkView = async (page: Page): Promise<void> => {
	await page.evaluate(
		({ css, html, sandbox, srcdoc }) => {
			const frame = document.createElement("iframe");
			frame.name = "probe-view";
			frame.setAttribute("sandbox", sandbox);
			frame.style.cssText =
				"background:#fff;height:600px;inset:0;position:fixed;width:600px;z-index:9999";
			frame.srcdoc = srcdoc;
			frame.onload = () => {
				const { port1, port2 } = new MessageChannel();
				port1.onmessage = ({ data }) => {
					if (data.type === "action") {
						document.body.dataset.probe = data.action;
					}
					if (data.type === "drawn") {
						document.body.dataset.drawn = "yes";
					}
				};
				addEventListener("probe-draw", () => {
					delete document.body.dataset.drawn;
					port1.postMessage({ html: '<input name="typed">', type: "html" });
				});
				frame.contentWindow?.postMessage("ground", "*", [port2]);
				port1.postMessage({ styles: css, type: "styles" });
				port1.postMessage({ html, type: "html" });
			};
			document.body.append(frame);
		},
		{
			css: HOSTILE_CSS,
			html: HOSTILE_HTML,
			sandbox: SANDBOX,
			srcdoc: viewDocument(),
		}
	);
	const view = page.frameLocator('iframe[name="probe-view"]');
	await view.getByText("Text stays").click();
	await page.locator('body[data-probe="go"]').waitFor();
	await view.getByText("Link").click();
	await view.getByRole("button", { name: "Send" }).click();
	await view.getByText("Shape").click({ force: true });
	await page.waitForTimeout(1500);
	assert.deepEqual(visited(), [], "a panel reached a server");

	const frame = page.frame({ name: "probe-view" });
	assert(frame, "the panel is there");
	assert.equal(frame.url(), "about:srcdoc", "the panel went somewhere");
	const inside = await frame.evaluate(() => {
		const attempt = (run: () => unknown) => {
			try {
				run();
				return "worked";
			} catch {
				return "refused";
			}
		};
		const names = [...document.querySelectorAll("main *")].flatMap((element) => [
			element.localName,
			...[...element.attributes].map(({ name }) => `@${name}`),
		]);
		return {
			app: attempt(() => window.parent.document.title),
			names: [...new Set(names)],
			pwned: "pwned" in window,
			storage: attempt(() => window.localStorage.length),
		};
	});
	assert.equal(inside.pwned, false, "code in a panel ran");
	assert.equal(inside.app, "refused", "a panel can reach the app");
	assert.equal(inside.storage, "refused", "a panel can reach storage");
	const bad = inside.names.filter((name) =>
		/^(?:@on|@href|@srcset|@action|@formaction|a$|base|embed|form$|iframe|image$|link|meta|object|script|style$|template|use$|video|audio)/.test(
			name
		)
	);
	assert.deepEqual(bad, [], "a panel let something through");

	// Who types in a page after typing in the panel goes on typing in the page.
	const draw = async () => {
		await page.evaluate(() => dispatchEvent(new Event("probe-draw")));
		await page.locator('body[data-drawn="yes"]').waitFor();
	};
	await draw();
	await view.locator("input").click();
	await page.evaluate(() => {
		const field = document.createElement("input");
		field.id = "probe-field";
		document.body.append(field);
		field.focus();
	});
	await draw();
	const focused = await page.evaluate(() => {
		const { activeElement } = document;
		document.querySelector("#probe-field")?.remove();
		return activeElement?.id;
	});
	assert.equal(focused, "probe-field", "a panel took the focus");

	// Past the list of tags the policy still holds. One at a time, so a failure
	// names what got out.
	const out: string[] = [];
	for (const way of PAST_THE_LIST) {
		await frame.evaluate(
			({ server, way }) => {
				const put = (html: string) => {
					document.body.innerHTML = html;
				};
				const ways: Record<string, () => unknown> = {
					beacon: () => navigator.sendBeacon(`${server}/raw-beacon`, "x"),
					fetch: () => fetch(`${server}/raw-fetch`).catch(() => undefined),
					iframe: () => put(`<iframe src="${server}/raw-iframe"></iframe>`),
					img: () => put(`<img src="${server}/raw-img">`),
					object: () => put(`<object data="${server}/raw-object"></object>`),
					script: () => {
						const script = document.createElement("script");
						script.src = `${server}/raw-script`;
						document.body.append(script);
					},
					style: () =>
						put(`<link rel="stylesheet" href="${server}/raw-style">`),
					video: () => put(`<video src="${server}/raw-video"></video>`),
				};
				ways[way]?.();
			},
			{ server: TRAP, way }
		);
		await page.waitForTimeout(600);
		out.push(...visited().map((visit) => `${way}: ${visit}`));
	}
	assert.deepEqual(
		out.filter((visit) => visit !== EMPTY_CONNECTION),
		[],
		"the panel's policy let something out"
	);
	await page.evaluate(() =>
		document.querySelector('iframe[name="probe-view"]')?.remove()
	);
	console.log("panel: nothing loads, runs or leaves");
};

const SEARCH = "Search pages or type a command";

const openPlugins = async (page: Page): Promise<void> => {
	await page.keyboard.press("ControlOrMeta+,");
	await page
		.getByRole("navigation", { name: "Settings sections" })
		.getByRole("button", { exact: true, name: "Plugins" })
		.click();
	// It is off until the plugins of the workspace are read.
	await page
		.getByRole("button", { disabled: false, name: "Add a plugin" })
		.waitFor();
};

const closeSettings = async (page: Page): Promise<void> => {
	await page.getByRole("button", { name: "Close settings" }).click();
	await page
		.getByRole("navigation", { name: "Settings sections" })
		.waitFor({ state: "hidden" });
};

/** Runs something from the palette. */
const runNamed = async (page: Page, name: string): Promise<void> => {
	await page.keyboard.press("ControlOrMeta+k");
	await page.getByPlaceholder(SEARCH).fill(name);
	await page.getByRole("option", { exact: true, name }).click();
	await page.getByPlaceholder(SEARCH).waitFor({ state: "hidden" });
};

/** How many of a plugin's commands and panels the palette has. */
const inPalette = async (page: Page, plugin: string): Promise<number> => {
	await page.keyboard.press("ControlOrMeta+k");
	await page.getByPlaceholder(SEARCH).fill(`${plugin}:`);
	await page.waitForTimeout(500);
	const count = await page
		.getByRole("option")
		.filter({ hasText: new RegExp(`^${plugin}: `) })
		.count();
	await page.keyboard.press("Escape");
	await page.getByPlaceholder(SEARCH).waitFor({ state: "hidden" });
	return count;
};

const question = (page: Page, name: string) =>
	page.getByRole("dialog", { name: `Turn on ${name}?` });

const turnOn = async (page: Page, name: string): Promise<void> => {
	const ask = question(page, name);
	await ask.getByRole("button", { exact: true, name: "Turn on" }).click();
	await ask.waitFor({ state: "hidden" });
	await page.getByRole("switch", { checked: true, name }).waitFor();
};

const remove = async (page: Page, name: string): Promise<void> => {
	await page.getByRole("button", { name: `Actions for ${name}` }).click();
	await page.getByRole("menuitem", { name: "Remove" }).click();
	await page
		.getByRole("dialog", { name: `Remove ${name}?` })
		.getByRole("button", { exact: true, name: "Remove" })
		.click();
	await page.getByRole("switch", { name }).waitFor({ state: "detached" });
};

const checkExample = async (page: Page): Promise<void> => {
	await openPlugins(page);
	await page.getByLabel("Plugin folder").setInputFiles(EXAMPLE);
	const ask = question(page, "Page stats");
	await ask.getByText("Read your pages").waitFor();
	await ask.getByRole("button", { name: "Cancel" }).click();
	await ask.waitFor({ state: "hidden" });
	await page.getByRole("switch", { checked: false, name: "Page stats" }).waitFor();
	await closeSettings(page);
	assert.equal(await inPalette(page, "Page stats"), 0, "it ran without a yes");

	await openPlugins(page);
	await page.getByRole("switch", { name: "Page stats" }).click();
	await turnOn(page, "Page stats");
	await closeSettings(page);
	await runNamed(page, "Page stats: Count words");
	await page.getByText("5 words, 1 min to read").waitFor();
	await runNamed(page, "Page stats: Open Page stats");
	const panel = page.locator('[data-slot="plugin-panel"]');
	await panel.frameLocator("iframe").getByText("Minutes to read").waitFor();
	console.log("example: installs, and adds a command and a panel");

	await page.reload();
	await page.getByLabel("Page content").getByText("One two three").waitFor();
	// It starts behind the page, so the palette may have it a little later.
	for (let left = 20; (await inPalette(page, "Page stats")) !== 2; left -= 1) {
		assert(left > 0, "it is not back after a reload");
	}
	await runNamed(page, "Page stats: Open Page stats");
	await panel.frameLocator("iframe").getByText("Words").first().waitFor();

	await openPlugins(page);
	await page.getByRole("switch", { name: "Page stats" }).click();
	await page.getByRole("switch", { checked: false, name: "Page stats" }).waitFor();
	await closeSettings(page);
	await panel.waitFor({ state: "detached" });
	assert.equal(await inPalette(page, "Page stats"), 0, "it is still there");

	await openPlugins(page);
	await remove(page, "Page stats");
	await page.getByText("This workspace has no plugins.").waitFor();
	await closeSettings(page);
	console.log("example: is back after a reload, turns off and is removed");
};

/** A plugin that tries to get at pages and the network, and shows how that went. */
const PROBE_MAIN = `
const tries = {
	list: () => ground.pages.list(),
	current: () => ground.pages.current(),
	read: () => ground.pages.read("Five words.md"),
	"read a file": () => ground.pages.read(".ground/plugins/probe/main.js"),
	"read outside": () => ground.pages.read("../Five words.md"),
	write: () => ground.pages.write("Five words.md", "Gone"),
	create: () => ground.pages.create({ title: "Made by a plugin" }),
	"open a page": () => ground.ui.openPage("Five words.md"),
	"ground.net": () => ground.net.fetch("https://example.com/"),
	"ground.net to here": () => ground.net.fetch(${JSON.stringify(`${TRAP}/net`)}),
	ai: () => ground.ai.ask("Hi"),
	fetch: () => fetch(${JSON.stringify(`${TRAP}/fetch`)}),
	storage: () => ground.storage.set("one", 1),
};
const worked = [];
for (const [name, run] of Object.entries(tries)) {
	try { await run(); worked.push(name); } catch {}
}
ground.panels.add({ id: "result", render: () => "<pre>" + JSON.stringify(worked) + "</pre>", title: "Result" });
ground.panels.open("result").catch(() => undefined);
`;
const probe = (permissions: Record<string, unknown>, version: string) => ({
	"main.js": PROBE_MAIN,
	"manifest.json": JSON.stringify({
		id: "probe",
		name: "Probe",
		permissions,
		version,
	}),
});

/** Turns the probe on and gives what it could do. */
const probeResult = async (page: Page): Promise<string[]> => {
	await turnOn(page, "Probe");
	await closeSettings(page);
	for (let left = 20; (await inPalette(page, "Probe")) === 0; left -= 1) {
		assert(left > 0, "the probe did not finish");
	}
	const panel = page.locator('[data-slot="plugin-panel"]');
	assert.equal(await panel.count(), 0, "a plugin opened its panel by itself");
	await runNamed(page, "Probe: Open Result");
	const text = await panel
		.frameLocator("iframe")
		.locator("pre")
		.textContent();
	return JSON.parse(text ?? "");
};

const checkProbe = async (page: Page): Promise<void> => {
	const install = (files: Record<string, string>) =>
		page.getByLabel("Plugin zip").setInputFiles({
			buffer: zip(files),
			mimeType: "application/zip",
			name: "probe.zip",
		});

	// A folder from someone else can hold a plugin. It is listed, and off.
	await writeFiles(
		page,
		Object.entries(probe({}, "1.0.0")).map(([name, text]) => [
			`.ground/plugins/probe/${name}`,
			text,
		])
	);
	await page.reload();
	await page.getByLabel("Page content").getByText("One two three").waitFor();
	await openPlugins(page);
	await page.getByRole("switch", { checked: false, name: "Probe" }).click();
	const ask = question(page, "Probe");
	await ask.getByText("It asks for nothing").waitFor();
	assert.deepEqual(await probeResult(page), ["storage"]);
	console.log("without permissions: no pages, no files, no network, no AI");

	// Another version is off again, until what it asks for is agreed to.
	await openPlugins(page);
	await install(probe({ read: true }, "1.1.0"));
	await ask.getByText("Read your pages").waitFor();
	assert.equal(
		await page
			.getByRole("switch", { includeHidden: true, name: "Probe" })
			.isChecked(),
		false,
		"new code is on without a yes"
	);
	assert.deepEqual(await probeResult(page), [
		"list",
		"current",
		"read",
		"open a page",
		"storage",
	]);
	assert.deepEqual(visited(), [], "the probe reached a server");
	console.log("with read: pages and nothing else");

	await openPlugins(page);
	await install({
		...probe({}, "1.2.0"),
		"../../../Five words.md": "Gone",
	});
	await page.getByText("file names that leave its folder").waitFor();
	await remove(page, "Probe");
	await closeSettings(page);
	await page.getByLabel("Page content").getByText("One two three").waitFor();
};

const server = spawn(
	["bun", "scripts/shots/serve.ts", "apps/web/out", PORT],
	{ cwd: ROOT, stderr: "inherit", stdout: "pipe" }
);
// Its first line says that it listens.
await server.stdout.getReader().read();
const browser = await chromium.launch({
	// Chrome's own guard of the local network would hide a hole in ours.
	args: [
		"--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests",
	],
	channel: "chrome",
});
try {
	const page = await browser.newPage({
		viewport: { height: VARIANT.height, width: VARIANT.width },
	});
	page.setDefaultTimeout(15_000);
	await page.goto(APP);
	await guideOpen(page);
	await checkRunner(page);
	await checkView(page);
	await importPage(page, VARIANT, {
		markdown: "One two three four five.\n",
		name: "Five words",
		text: "One two three",
	});
	await checkExample(page);
	await checkProbe(page);
} finally {
	await browser.close();
	server.kill();
	trap.stop(true);
}
