// Writes the latest release (version, date and file sizes) into the landing
// page, so the page shows it from the first paint instead of swapping an older
// release's date for it. The numbers come from the page's own worker, asked
// here without its cache.
//
// Use: node .github/scripts/landing-release.mjs v0.2.11
// Run by release.yml after a release is published.

import { readFile, writeFile } from "node:fs/promises";

const PAGE = "apps/landing/public/index.html";
const [, , tag] = process.argv;
const token = process.env.GH_TOKEN;

// Signed in, GitHub's API does not run out of requests on a shared runner.
const plainFetch = globalThis.fetch;
globalThis.fetch = (url, options) =>
	plainFetch(url, {
		headers: {
			...options.headers,
			...(token ? { authorization: `Bearer ${token}` } : {}),
		},
	});

const source = await readFile("apps/landing/worker.js", "utf8");
const { default: worker } = await import(
	`data:text/javascript,${encodeURIComponent(source)}`
);
const response = await worker.fetch(
	new Request("https://ground.jiaweing.com/release.json"),
	{}
);
const { date, sizes, version } = await response.json();
if (`v${version}` !== tag) {
	throw new Error(`The latest release is v${version}, not ${tag}`);
}

const sizeOf = (name) => {
	if (!sizes[name]) {
		throw new Error(`No size for ${name}`);
	}
	return sizes[name];
};
const day = new Date(date).toLocaleDateString("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});

const page = await readFile(PAGE, "utf8");
const next = page
	.replace(/(<span data-version>)[^<]*/g, `$1${version}`)
	.replace(
		/(<time data-date datetime=")[^"]*("\s*>)[^<]*/g,
		`$1${date}$2${day} UTC`
	)
	.replace(
		/(data-note=")[^"]*("\s+href="\/download\/([\w-]+)")/g,
		(_, before, after, name) => `${before}${sizeOf(name)}${after}`
	)
	.replace(
		/(data-size="([\w-]+)">)[^<]*/g,
		(_, before, name) => `${before}${sizeOf(name)}`
	);
await writeFile(PAGE, next);
console.log(next === page ? "Already up to date" : `The page shows ${tag}`);
