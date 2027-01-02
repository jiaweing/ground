// An example plugin: a command that counts the words of the open page, and a
// panel that shows its numbers and headings. It asks for one permission, to
// read pages. See https://docs-ground.amajor.ai/docs/plugin-build.

const { commands, events, pages, panels, settings, ui } = globalThis.ground;

const PANEL = "stats";
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const HEADING = /^(#{1,6})\s+(.+)$/;
const TASK = /^\s*[-*+] \[([ xX])\]/;
const FENCE = /^\s*(?:```|~~~)/;
const UNSAFE = /[&<>"]/g;
const ENTITIES = { '"': "&quot;", "&": "&amp;", "<": "&lt;", ">": "&gt;" };

/** Page text goes into the panel as text, never as HTML. */
const safe = (text) => text.replace(UNSAFE, (mark) => ENTITIES[mark]);

const readStats = (text) => {
	const headings = [];
	let done = 0;
	let tasks = 0;
	let inCode = false;
	for (const line of text.split("\n")) {
		if (FENCE.test(line)) {
			inCode = !inCode;
			continue;
		}
		if (inCode) {
			continue;
		}
		const heading = line.match(HEADING);
		if (heading) {
			headings.push({ level: heading[1].length, title: heading[2] });
		}
		const task = line.match(TASK);
		if (task) {
			tasks += 1;
			done += task[1] === " " ? 0 : 1;
		}
	}
	return { done, headings, tasks, words: text.match(WORD)?.length ?? 0 };
};

/** The open page with its numbers, or null when no page is open. */
const openStats = async () => {
	const current = await pages.current();
	if (!current) {
		return null;
	}
	const [{ text, title }, { speed }] = await Promise.all([
		pages.read(current.path),
		settings.get(),
	]);
	const stats = readStats(text);
	return {
		...stats,
		minutes: Math.max(1, Math.round(stats.words / speed)),
		title,
	};
};

const count = (value, one) => `${value} ${value === 1 ? one : `${one}s`}`;

commands.add({
	id: "count",
	name: "Count words",
	run: async () => {
		const stats = await openStats();
		await ui.toast(
			stats
				? `${count(stats.words, "word")}, ${stats.minutes} min to read`
				: "No page is open"
		);
	},
});

panels.add({
	id: PANEL,
	render: async () => {
		const stats = await openStats();
		if (!stats) {
			return "<p>No page is open.</p>";
		}
		const rows = [
			["Words", stats.words],
			["Minutes to read", stats.minutes],
			["Tasks done", `${stats.done} of ${stats.tasks}`],
		];
		const headings = stats.headings.map(
			({ level, title }) =>
				`<li style="padding-left: ${(level - 1) * 12}px">${safe(title)}</li>`
		);
		return `
			<h2>${safe(stats.title)}</h2>
			<dl>
				${rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join("")}
			</dl>
			${headings.length > 0 ? `<h3>Headings</h3><ul>${headings.join("")}</ul>` : ""}
		`;
	},
	title: "Page stats",
});

const refresh = () => panels.refresh(PANEL);
events.on("page-opened", refresh);
events.on("pages-changed", refresh);
events.on("settings-changed", refresh);
