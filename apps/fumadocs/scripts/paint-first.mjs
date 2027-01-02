// The pages are complete without their scripts, but Next starts all of them
// with the page, and a slow phone then runs them before it shows the text.
// This moves them behind the first paint: each page lists its scripts in one
// line at the end and adds them once the text is on screen.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = join(import.meta.dirname, "..", "out");
const SCRIPT =
	/<script src="(\/_next\/static\/chunks\/[\w.~-]+\.js)" (?:id="([\w:-]+)" )?async=""><\/script>/g;
const PRELOAD =
	/<link rel="preload" as="script" fetchPriority="low" href="\/_next\/static\/chunks\/[\w.~-]+\.js"\/>/g;

// A tab opened in the background has no first paint to wait for.
const START = `(l=>{const g=()=>{for(const[s,i]of l){const e=document.createElement("script");e.async=true;e.src=s;if(i)e.id=i;document.head.append(e)}};document.hidden?g():requestAnimationFrame(()=>setTimeout(g))})`;

let pages = 0;
for (const name of readdirSync(out, { recursive: true })) {
	if (!name.endsWith(".html")) {
		continue;
	}
	const file = join(out, name);
	const html = readFileSync(file, "utf8");
	const scripts = [...html.matchAll(SCRIPT)].map(([, src, id]) =>
		id ? [src, id] : [src]
	);
	const end = html.lastIndexOf("</body>");
	if (scripts.length === 0 || end === -1) {
		throw new Error(`${name} has no scripts to move: did Next change?`);
	}
	const loader = `<script>${START}(${JSON.stringify(scripts)})</script>`;
	writeFileSync(
		file,
		`${html.slice(0, end)}${loader}${html.slice(end)}`
			.replaceAll(SCRIPT, "")
			.replaceAll(PRELOAD, "")
	);
	pages += 1;
}
console.log(`Scripts start after the first paint on ${pages} pages.`);
