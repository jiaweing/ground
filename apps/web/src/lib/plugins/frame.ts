/**
 * The two documents plugins live in, and the code of Ground's that runs there.
 *
 * Both are iframes with `sandbox="allow-scripts"`, so each has an origin of its
 * own: no pages, no storage, no cookies and no way into the app's window. The
 * policies below close the network on top of that.
 *
 * - The runner starts the plugin's worker. A worker started by the app itself
 *   would share the app's origin and with it every page, so the sandboxed
 *   frame starts it, and the worker takes over that frame's origin and policy.
 * - The view shows a panel. No plugin code runs in it: the worker hands over
 *   HTML, and `VIEW_CODE` copies only what it knows into the document.
 *
 * Keep this file free of imports: the browser check (scripts/checks/plugins.ts)
 * loads it to attack the same documents.
 */

const runnerPolicy = (nonce: string) =>
	[
		"default-src 'none'",
		`script-src 'nonce-${nonce}' blob:`,
		"worker-src blob:",
		"connect-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
	].join("; ");

const viewPolicy = (nonce: string) =>
	[
		"default-src 'none'",
		`script-src 'nonce-${nonce}'`,
		"style-src 'unsafe-inline'",
		"img-src data:",
		"font-src data:",
		"connect-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
	].join("; ");

export const SANDBOX = "allow-scripts";

const frameDocument = (
	policy: (nonce: string) => string,
	code: string,
	head = ""
): string => {
	const nonce = crypto.randomUUID();
	return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy(nonce)}">${head}</head><body><script nonce="${nonce}">${code}</script></body></html>`;
};

/** Starts the worker with the code it is sent, and says when that fails. */
const RUNNER_CODE = `
addEventListener("message", (event) => {
	if (event.source !== parent) return;
	const [port, control] = event.ports;
	const file = new Blob([event.data], { type: "text/javascript" });
	const worker = new Worker(URL.createObjectURL(file));
	worker.onerror = (problem) => {
		problem.preventDefault();
		control.postMessage(problem.message || "The plugin could not start.");
	};
	worker.postMessage(null, [port]);
}, { once: true });
`;

/** What a worker has no use for here. The policy stops these; taking them away gives a clear error. */
const REMOVED = [
	"BroadcastChannel",
	"EventSource",
	"SharedWorker",
	"WebSocket",
	"WebSocketStream",
	"WebTransport",
	"Worker",
	"XMLHttpRequest",
	"caches",
	"cookieStore",
	"fetch",
	"importScripts",
	"indexedDB",
];

/**
 * The plugin's side of the channel: makes `ground` and answers what the app
 * asks for. It runs in the plugin's own worker, so nothing here is trusted:
 * the app checks every call again (calls.ts).
 */
const WORKER_CODE = `
((identity) => {
	for (const name of ${JSON.stringify(REMOVED)}) {
		for (let at = self; at; at = Object.getPrototypeOf(at)) {
			try { delete at[name]; } catch {}
		}
		try { Object.defineProperty(self, name, { value: undefined }); } catch {}
	}
	const commands = new Map();
	const panels = new Map();
	const events = new Map();
	const waiting = new Map();
	const unsent = [];
	let port = null;
	let last = 0;
	let shown = null;
	const send = (message) => port ? port.postMessage(message) : unsent.push(message);
	const problem = (error) => send({
		message: String(error?.message ?? error).slice(0, 500),
		type: "problem",
	});
	const call = (method, args) => new Promise((resolve, reject) => {
		last += 1;
		send({ args: args ?? null, id: last, method, type: "call" });
		waiting.set(last, { reject, resolve });
	});
	const draw = async (id) => {
		const panel = panels.get(id);
		if (!panel || shown !== id) return;
		const html = String(await panel.render());
		if (shown === id) await call("panels.draw", { html, id });
	};
	const handle = {
		action: async ({ action, panel }) => {
			await panels.get(panel)?.onAction?.(action);
			await draw(panel);
		},
		event: async ({ name, value }) => {
			await Promise.all([...(events.get(name) ?? [])].map((listener) => listener(value)));
		},
		hide: () => { shown = null; },
		ping: () => send({ type: "pong" }),
		result: ({ error, id, ok, value }) => {
			const call = waiting.get(id);
			waiting.delete(id);
			if (ok) call?.resolve(value);
			else call?.reject(new Error(error));
		},
		run: async ({ command }) => { await commands.get(command)?.(); },
		show: async ({ panel }) => {
			shown = panel;
			await draw(panel);
		},
	};
	const ground = {
		ai: { ask: (question, options) => call("ai.ask", { question, system: options?.system }) },
		commands: {
			add: ({ id, name, run }) => {
				commands.set(id, run);
				return call("commands.add", { id, name });
			},
		},
		events: {
			on: (name, listener) => {
				const listeners = events.get(name) ?? new Set();
				events.set(name, listeners.add(listener));
				return () => { listeners.delete(listener); };
			},
		},
		net: { fetch: (address, options) => call("net.fetch", { ...options, address: String(address) }) },
		pages: {
			create: ({ parent, text, title }) => call("pages.create", { parent, text, title }),
			current: () => call("pages.current"),
			list: () => call("pages.list"),
			read: (path) => call("pages.read", { path }),
			write: (path, text) => call("pages.write", { path, text }),
		},
		panels: {
			add: (panel) => {
				panels.set(panel.id, panel);
				return call("panels.add", { id: panel.id, title: panel.title });
			},
			open: (id) => call("panels.open", { id }),
			refresh: (id) => draw(id),
		},
		plugin: identity,
		settings: { get: () => call("settings.get") },
		storage: {
			get: (key) => call("storage.get", { key }),
			remove: (key) => call("storage.remove", { key }),
			set: (key, value) => call("storage.set", { key, value }),
		},
		ui: {
			openPage: (path) => call("ui.openPage", { path }),
			toast: (message) => call("ui.toast", { message: String(message) }),
		},
	};
	for (const group of Object.values(ground)) Object.freeze(group);
	Object.defineProperty(self, "ground", { value: Object.freeze(ground) });
	self.addEventListener("unhandledrejection", (event) => {
		event.preventDefault();
		problem(event.reason);
	});
	self.addEventListener("message", (event) => {
		port = event.ports[0];
		port.onmessage = async ({ data }) => {
			try { await handle[data.type]?.(data); } catch (error) { problem(error); }
		};
		for (const message of unsent.splice(0)) port.postMessage(message);
	}, { once: true });
})`;

/** The worker's whole script: Ground's part, then the plugin's own code. */
export const workerSource = (
	identity: { id: string; version: string },
	main: string
): string =>
	`${WORKER_CODE}(${JSON.stringify(identity)});
(async () => {
${main}
})();`;

/** The document the plugin's worker starts in. */
export const runnerDocument = (): string =>
	frameDocument(runnerPolicy, RUNNER_CODE);

const words = (text: string): string => JSON.stringify(text.split(" "));

/**
 * Draws a panel. Everything in it is made anew from a list of tags and
 * attributes known to load nothing and go nowhere, so a tag that is not on the
 * list (a script, a link, a frame, a refresh) never reaches the document.
 */
const VIEW_CODE = `
(() => {
	const TAGS = new Set(${words("abbr b blockquote br button caption code col colgroup dd del details div dl dt em fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img input ins kbd label legend li main mark meter nav ol optgroup option p pre progress s section select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul")});
	const SVG_TAGS = new Set(${words("circle ellipse g line path polygon polyline rect svg text tspan")});
	const DROPPED = new Set(${words("base embed frame frameset iframe link math meta noscript object script style template title")});
	const ATTRIBUTES = new Set(${words("alt checked class colspan cx cy d datetime dir disabled fill fill-opacity fill-rule for font-size font-weight height high id lang low max maxlength min multiple name open opacity optimum pattern placeholder points r readonly required role rows rowspan rx ry scope selected size span start step stroke stroke-dasharray stroke-linecap stroke-linejoin stroke-opacity stroke-width style tabindex text-anchor title transform type value viewBox width wrap x x1 x2 y y1 y2")});
	const INPUTS = new Set(${words("checkbox color date datetime-local email month number radio range search text time url week")});
	const SVG = "http://www.w3.org/2000/svg";
	const DEEPEST = 100;
	const MOST = 50000;
	const IMAGE = "data:image/";
	const root = document.createElement("main");
	const styles = document.createElement("style");
	const theme = document.documentElement.style;
	document.head.append(styles);
	document.body.replaceChildren(root);
	let port = null;
	let left = 0;

	const allowed = (tag, name, value) => {
		if (name.startsWith("data-") || name.startsWith("aria-")) return true;
		if (name === "src") return tag === "img" && value.startsWith(IMAGE);
		if (name === "type" && tag === "input") return INPUTS.has(value.toLowerCase());
		return ATTRIBUTES.has(name);
	};

	const copy = (from, to, depth) => {
		for (const node of from.childNodes) {
			left -= 1;
			if (left < 0 || depth > DEEPEST) return;
			if (node.nodeType === 3) {
				to.append(node.data);
				continue;
			}
			if (node.nodeType !== 1) continue;
			const tag = node.localName;
			if (DROPPED.has(tag)) continue;
			const svg = node.namespaceURI === SVG && SVG_TAGS.has(tag);
			if (!(svg || TAGS.has(tag))) {
				copy(node, to, depth + 1);
				continue;
			}
			const made = svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
			for (const { name, value } of node.attributes) {
				if (allowed(tag, name, value)) made.setAttribute(name, value);
			}
			if (tag === "button") made.setAttribute("type", "button");
			copy(node, made, depth + 1);
			to.append(made);
		}
	};

	const isField = (element) => element.matches("input, select, textarea");
	const valueOf = (field) => field.type === "checkbox" ? field.checked : field.value;
	const fields = () => {
		const found = [];
		for (const field of root.querySelectorAll("input[name], select[name], textarea[name]")) {
			if (field.type !== "radio" || field.checked) {
				found.push([field.getAttribute("name"), valueOf(field)]);
			}
		}
		return Object.fromEntries(found);
	};
	const act = (element) => port?.postMessage({
		action: element.dataset.action,
		fields: fields(),
		type: "action",
		value: element.dataset.value ?? (isField(element) ? String(valueOf(element)) : ""),
	});
	const sender = (event) => event.target instanceof Element ? event.target.closest("[data-action]") : null;

	root.addEventListener("click", (event) => {
		const element = sender(event);
		if (element && !isField(element)) act(element);
	});
	root.addEventListener("change", (event) => {
		const element = sender(event);
		if (element && isField(element)) act(element);
	});
	addEventListener("keydown", (event) => {
		if (event.key === "Escape" && !event.isComposing) port?.postMessage({ type: "close" });
	});

	/** The field being typed in keeps its place when the panel is drawn again. */
	const draw = (html) => {
		// Typing that goes on in the app stays there.
		const before = document.hasFocus() ? document.activeElement : null;
		const name = before instanceof Element ? before.getAttribute("name") : null;
		const typed = before instanceof HTMLInputElement || before instanceof HTMLTextAreaElement;
		const place = typed ? [before.selectionStart, before.selectionEnd] : null;
		const next = document.createDocumentFragment();
		left = MOST;
		copy(new DOMParser().parseFromString(html, "text/html").body, next, 0);
		root.replaceChildren(next);
		if (!name) return;
		const after = [...root.querySelectorAll("[name]")].find((field) => field.getAttribute("name") === name);
		after?.focus({ preventScroll: true });
		try { if (place) after?.setSelectionRange(...place); } catch {}
	};

	addEventListener("message", (event) => {
		if (event.source !== parent) return;
		port = event.ports[0];
		port.onmessage = ({ data }) => {
			if (data.type === "html") {
				draw(data.html);
				requestAnimationFrame(() => setTimeout(() => port.postMessage({ type: "drawn" })));
			}
			if (data.type === "styles") styles.textContent = data.styles;
			if (data.type === "theme") {
				for (const [name, value] of Object.entries(data.theme)) theme.setProperty(name, value);
			}
		};
	}, { once: true });
})();
`;

/** How a panel looks before the plugin's own styles, in the app's colours. */
const VIEW_STYLES = `<style>
*, ::before, ::after { box-sizing: border-box; }
html { background: transparent; color: var(--foreground); font: 14px/1.5 ui-sans-serif, system-ui, sans-serif; }
body { margin: 0; }
main { overflow-wrap: anywhere; padding: 4px 16px 24px; }
h1, h2, h3, h4, h5, h6 { font-size: 14px; font-weight: 500; margin: 0 0 8px; }
h1, h2 { font-size: 16px; }
p { margin: 0 0 12px; }
img, svg { max-width: 100%; }
code, pre { font-family: ui-monospace, monospace; font-size: 13px; }
pre { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
td, th { padding: 6px 8px 6px 0; text-align: left; }
th { color: var(--muted-foreground); font-weight: 500; }
button { background: var(--muted); border: 0; border-radius: 999px; color: inherit; cursor: pointer; font: inherit; font-weight: 500; min-height: 32px; padding: 4px 14px; }
button:hover { background: var(--accent); }
button:disabled { cursor: default; opacity: 0.5; }
input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"]), select, textarea { background: var(--muted); border: 0; border-radius: 16px; color: inherit; font: inherit; min-height: 36px; padding: 6px 12px; width: 100%; }
input[type="checkbox"], input[type="radio"], input[type="range"] { accent-color: var(--primary); }
:focus-visible { outline: 2px solid var(--muted-foreground); outline-offset: 2px; }
@media (pointer: coarse) {
	html { font-size: 16px; }
	button, input:not([type="checkbox"], [type="radio"]), select, textarea { min-height: 44px; }
}
</style>`;

/** The document a panel is drawn in. */
export const viewDocument = (): string =>
	frameDocument(viewPolicy, VIEW_CODE, VIEW_STYLES);
