import type { PluginEvents, Settings } from "@ground/plugin-api/api";
import { ADDED_LIMIT } from "@ground/plugin-api/limits";
import { compareVersions, type Manifest } from "@ground/plugin-api/manifest";
import { asksNoMore } from "@ground/plugin-api/permissions";
import { toast } from "sonner";
import type { Lent } from "@/lib/plugins/calls";
import {
	clearData,
	grantOf,
	isOn,
	saveGrant,
	settingsOf,
} from "@/lib/plugins/grants";
import {
	type Installed,
	installedPlugins,
	removeInstalled,
	writeInstalled,
} from "@/lib/plugins/installed";
import { lendPages, lendRest, type PluginApp } from "@/lib/plugins/lent";
import type { PluginPackage } from "@/lib/plugins/package-files";
import { type Running, startPlugin, type ToPlugin } from "@/lib/plugins/run";
import {
	clearPlugins,
	openPanelNow,
	type PluginRow,
	setPlugins,
} from "@/lib/plugins/state";
import { APP_VERSION } from "@/lib/problems";
import type { Workspace } from "@/lib/workspace";

/**
 * Installs, turns on, runs and removes the plugins of the open workspace
 * (docs/plan.md, Plugins). A plugin runs only while the user said yes to
 * exactly these files, and what runs is what was read then, not what the
 * folder holds later.
 */

/** Messages from one plugin, at most this many in this time. */
const MESSAGES = 5;
const MESSAGES_MS = 10_000;
/** Saves and renames come in groups. Plugins hear of a group once. */
const CHANGED_MS = 500;

interface Run {
	/** Whether the user did something in it since it last opened a panel. */
	asked: boolean;
	commands: Map<string, string>;
	pack: PluginPackage;
	panels: Map<string, string>;
	running: Running;
	stop: () => void;
}

let app: PluginApp | null = null;
let installed: Installed[] = [];
const runs = new Map<string, Run>();
/** What went wrong last with each plugin, for the settings. */
const problems = new Map<string, string>();

let turn: Promise<unknown> = Promise.resolve();

/**
 * One change at a time: two installs of a plugin would mix their files. It is
 * for the workspace that is open now, and not for one opened while it waits.
 */
const inTurn = <Result>(
	work: (open: PluginApp) => Promise<Result>
): Promise<Result> => {
	const open = app;
	const next = turn.then(() => {
		if (!open) {
			throw new Error("The workspace is not open yet. Try again.");
		}
		if (app !== open) {
			throw new Error("Another workspace was opened. Try again there.");
		}
		return work(open);
	});
	turn = next.catch(() => undefined);
	return next;
};

const tooNew = ({ minAppVersion }: Manifest): string | null =>
	minAppVersion &&
	APP_VERSION !== "dev" &&
	compareVersions(minAppVersion, APP_VERSION) > 0
		? `It needs Ground ${minAppVersion} or later.`
		: null;

const rowOf = (
	workspace: Workspace,
	{ id, pack, problem }: Installed
): PluginRow => {
	const saved = grantOf(workspace, id);
	return {
		hash: pack?.hash ?? null,
		id,
		manifest: pack?.manifest ?? null,
		on: runs.has(id),
		problem: problem ?? problems.get(id) ?? null,
		repo: saved?.repo ?? null,
		values: pack ? settingsOf(pack.manifest, saved) : {},
	};
};

/**
 * Passes on what the user did. It lets the plugin open one panel: one that
 * opens them by itself could keep the user out of the rest of the app.
 */
const sendFromUser = (run: Run, to: ToPlugin): void => {
	run.asked = true;
	run.running.send(to);
};

/** Shows what there is now: in the palette and in the settings. */
const show = () => {
	if (!app) {
		return;
	}
	const { workspace } = app;
	setPlugins({
		actions: [...runs].flatMap(([id, run]) => {
			const { commands, pack, panels } = run;
			const { name } = pack.manifest;
			return [
				...[...commands].map(([command, label]) => ({
					key: `command:${id}:${command}`,
					label: `${name}: ${label}`,
					run: () => sendFromUser(run, { command, type: "run" }),
				})),
				...[...panels].map(([panel, title]) => ({
					key: `panel:${id}:${panel}`,
					label: `${name}: Open ${title}`,
					run: () => openPanel(id, panel),
				})),
			];
		}),
		rows: installed.map((each) => rowOf(workspace, each)),
		unread: false,
	});
};

export const closePanel = (): void => {
	const open = openPanelNow();
	if (open) {
		runs.get(open.plugin)?.running.send({ type: "hide" });
		setPlugins({ panel: null });
	}
};

const openPanel = (id: string, panel: string): void => {
	const run = runs.get(id);
	const title = run?.panels.get(panel);
	if (!(run && title)) {
		throw new Error(`There is no panel ${panel}.`);
	}
	const open = openPanelNow();
	if (open?.plugin === id && open.id === panel) {
		return;
	}
	closePanel();
	setPlugins({
		panel: {
			act: (action) => sendFromUser(run, { action, panel, type: "action" }),
			html: null,
			id: panel,
			plugin: id,
			pluginName: run.pack.manifest.name,
			styles: run.pack.styles,
			title,
		},
	});
	run.running.send({ panel, type: "show" });
};

const openPanelByPlugin = (id: string, panel: string): void => {
	const run = runs.get(id);
	if (!run?.asked) {
		throw new Error("A panel opens only after the user does something.");
	}
	run.asked = false;
	openPanel(id, panel);
};

/** Says which plugin a message is from, and holds back one that keeps talking. */
const messenger = ({ name }: Manifest) => {
	let times: number[] = [];
	return (say: (from: { description: string }) => void): boolean => {
		const now = Date.now();
		times = times.filter((time) => now - time < MESSAGES_MS);
		if (times.length >= MESSAGES) {
			return false;
		}
		times.push(now);
		say({ description: name });
		return true;
	};
};

const stop = (id: string): void => {
	const run = runs.get(id);
	if (!run) {
		return;
	}
	runs.delete(id);
	run.stop();
	if (openPanelNow()?.plugin === id) {
		setPlugins({ panel: null });
	}
};

/** Adds to what a plugin has in the palette, as far as the limit. */
const addTo = (to: Map<string, string>, id: string, label: string): void => {
	if (!to.has(id) && to.size >= ADDED_LIMIT) {
		throw new Error(`A plugin can add ${ADDED_LIMIT} at most.`);
	}
	to.set(id, label);
	show();
};

const start = (open: PluginApp, pack: PluginPackage): void => {
	const { manifest } = pack;
	const { id, permissions } = manifest;
	const needs = tooNew(manifest);
	if (needs) {
		problems.set(id, needs);
		return;
	}
	const { workspace } = open;
	const abort = new AbortController();
	const { signal } = abort;
	const commands = new Map<string, string>();
	const panels = new Map<string, string>();
	const message = messenger(manifest);
	const lent: Lent = {
		...lendPages(open, permissions, signal),
		...lendRest(open, id, permissions, signal),
		addCommand: (command) => addTo(commands, command.id, command.name),
		addPanel: (panel) => addTo(panels, panel.id, panel.title),
		drawPanel: ({ html, id: panel }) => {
			const shown = openPanelNow();
			if (shown?.plugin === id && shown.id === panel) {
				setPlugins({ panel: { ...shown, html } });
			}
		},
		openPanel: (panel) => openPanelByPlugin(id, panel),
		settings: () => settingsOf(manifest, grantOf(workspace, id)),
		toast: (text) => {
			if (!message((from) => toast(text, from))) {
				throw new Error("Too many messages. Try again in a moment.");
			}
		},
	};
	problems.delete(id);
	const running = startPlugin({
		lent,
		onProblem: (text) => {
			problems.set(id, text);
			message((from) => toast.error(text, from));
			show();
		},
		onStopped: (reason) => {
			problems.set(id, reason);
			// Off until the user wants it back, so it does not do this at every start.
			const saved = grantOf(workspace, id);
			saveGrant(workspace, id, saved && { ...saved, on: false });
			stop(id);
			message((from) => toast.error(reason, from));
			show();
		},
		pack,
		permissions,
	});
	runs.set(id, {
		asked: false,
		commands,
		pack,
		panels,
		running,
		stop: () => {
			abort.abort();
			running.stop();
		},
	});
};

/** Reads the plugins again, and runs the ones that are on and no others. */
const reload = async (open: PluginApp): Promise<void> => {
	const found = await installedPlugins(open.workspace);
	if (app !== open) {
		return;
	}
	installed = found;
	const wanted = new Map<string, PluginPackage>();
	for (const { id, pack } of found) {
		if (pack && isOn(grantOf(open.workspace, id), pack.hash)) {
			wanted.set(id, pack);
		}
	}
	for (const [id, { pack }] of runs) {
		if (wanted.get(id)?.hash !== pack.hash) {
			stop(id);
		}
	}
	for (const [id, pack] of wanted) {
		if (!runs.has(id)) {
			start(open, pack);
		}
	}
	show();
};

/** Runs the plugins of a workspace until the function it returns is called. */
export const openPlugins = (open: PluginApp): (() => void) => {
	app = open;
	refreshPlugins().catch(() => {
		if (app === open) {
			setPlugins({ unread: true });
		}
	});
	return () => {
		if (app !== open) {
			return;
		}
		app = null;
		installed = [];
		problems.clear();
		for (const id of [...runs.keys()]) {
			stop(id);
		}
		clearPlugins();
	};
};

export const refreshPlugins = (): Promise<void> => inTurn(reload);

/**
 * Turns on the plugin whose files have this hash, with the permissions in its
 * manifest: what the user was shown and said yes to.
 */
export const turnOn = (id: string, hash: string): Promise<void> =>
	inTurn(async (open) => {
		await reload(open);
		const pack = installed.find((each) => each.id === id)?.pack;
		if (pack?.hash !== hash) {
			throw new Error("The plugin changed. Look at what it can do again.");
		}
		const needs = tooNew(pack.manifest);
		if (needs) {
			throw new Error(needs);
		}
		const saved = grantOf(open.workspace, id);
		saveGrant(open.workspace, id, {
			hash,
			on: true,
			permissions: pack.manifest.permissions,
			repo: saved?.repo ?? null,
			settings: saved?.settings ?? {},
		});
		if (!runs.has(id)) {
			start(open, pack);
		}
		show();
	});

export const turnOff = (id: string): Promise<void> =>
	inTurn((open) => {
		const saved = grantOf(open.workspace, id);
		saveGrant(open.workspace, id, saved && { ...saved, on: false });
		problems.delete(id);
		stop(id);
		show();
		return Promise.resolve();
	});

/**
 * Writes a plugin into the workspace, in place of the one with its id. It is
 * off, except for an update from the repo the one before came from that asks
 * for nothing new. What the one before kept is for that repo's plugin only.
 */
export const installPlugin = (
	pack: PluginPackage,
	repo: string | null
): Promise<PluginRow> =>
	inTurn(async (open) => {
		const { workspace } = open;
		const { id, permissions } = pack.manifest;
		const needs = tooNew(pack.manifest);
		if (needs) {
			throw new Error(needs);
		}
		const saved = grantOf(workspace, id);
		const running = runs.get(id);
		const sameRepo = repo !== null && saved?.repo === repo;
		const on =
			sameRepo &&
			running !== undefined &&
			isOn(saved, running.pack.hash) &&
			asksNoMore(permissions, running.pack.manifest.permissions);
		stop(id);
		problems.delete(id);
		try {
			await writeInstalled(workspace, pack);
		} catch (error) {
			await reload(open);
			throw error;
		}
		if (!sameRepo) {
			clearData(workspace, id);
		}
		saveGrant(workspace, id, {
			hash: pack.hash,
			on,
			permissions,
			repo,
			settings: sameRepo ? saved.settings : {},
		});
		await reload(open);
		const now = installed.find((each) => each.id === id);
		if (!now) {
			throw new Error("The plugin could not be written to the workspace.");
		}
		return rowOf(workspace, now);
	});

export const removePlugin = (id: string): Promise<void> =>
	inTurn(async (open) => {
		stop(id);
		problems.delete(id);
		// Off first: files that could not be removed do not come back on.
		saveGrant(open.workspace, id, null);
		clearData(open.workspace, id);
		await removeInstalled(open.workspace, id);
		await reload(open);
	});

const send = <Name extends keyof PluginEvents>(
	run: Run,
	name: Name,
	value: PluginEvents[Name]
) => run.running.send({ name, type: "event", value });

export const changeSettings = (id: string, values: Settings): Promise<void> =>
	inTurn((open) => {
		const pack = installed.find((each) => each.id === id)?.pack;
		if (pack) {
			const saved = grantOf(open.workspace, id);
			const next = {
				hash: pack.hash,
				on: false,
				permissions: pack.manifest.permissions,
				repo: null,
				...saved,
				settings: values,
			};
			saveGrant(open.workspace, id, next);
			const run = runs.get(id);
			if (run) {
				send(run, "settings-changed", settingsOf(pack.manifest, next));
			}
			show();
		}
		return Promise.resolve();
	});

/** Tells the plugins that may read pages. The others do not learn that there are any. */
const tell = <Name extends "page-opened" | "pages-changed">(
	name: Name,
	value: PluginEvents[Name]
): void => {
	for (const run of runs.values()) {
		if (run.pack.manifest.permissions.read) {
			send(run, name, value);
		}
	}
};

export const pageOpened = (page: PluginEvents["page-opened"]): void =>
	tell("page-opened", page);

let changed: ReturnType<typeof setTimeout> | null = null;

export const pagesChanged = (): void => {
	if (changed === null) {
		changed = setTimeout(() => {
			changed = null;
			tell("pages-changed", null);
		}, CHANGED_MS);
	}
};
