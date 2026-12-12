/** Serve a Next.js static export the way the desktop shell does: files only, no Node server. */
import { join, normalize } from "node:path";
import { argv, file as bunFile, serve } from "bun";

const LEADING_SLASHES = /^([/\\])+/;
const [root = "apps/web/out", portArg = "4173"] = argv.slice(2);
const base = normalize(root);

async function isFile(path: string): Promise<boolean> {
	const file = bunFile(path);
	if (!(await file.exists())) {
		return false;
	}
	return (await file.stat()).isFile();
}

async function resolveFile(pathname: string) {
	const clean = normalize(decodeURIComponent(pathname)).replace(
		LEADING_SLASHES,
		""
	);
	if (clean.startsWith("..")) {
		return null;
	}
	const candidates = [
		join(base, clean),
		join(base, `${clean}.html`),
		join(base, clean, "index.html"),
	];
	const found = await Promise.all(candidates.map(isFile));
	const index = found.indexOf(true);
	return index >= 0 ? bunFile(candidates[index] as string) : null;
}

const server = serve({
	async fetch(request) {
		const { pathname } = new URL(request.url);
		const file = await resolveFile(pathname === "/" ? "index.html" : pathname);
		if (file) {
			return new Response(file);
		}
		const notFound = bunFile(join(base, "404.html"));
		return new Response((await notFound.exists()) ? notFound : "Not found", {
			headers: { "content-type": "text/html; charset=utf-8" },
			status: 404,
		});
	},
	hostname: "127.0.0.1",
	port: Number(portArg),
});

process.stdout.write(`serving ${base} on ${server.url}\n`);
