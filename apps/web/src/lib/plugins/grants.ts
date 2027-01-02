import type { Json, Settings } from "@ground/plugin-api/api";
import { STORAGE_LIMIT } from "@ground/plugin-api/limits";
import type { Manifest, Setting } from "@ground/plugin-api/manifest";
import { z } from "zod";
import { storageKey } from "@/lib/open-pages";
import { GRANTS_KEY } from "@/lib/plugins/state";
import type { Workspace } from "@/lib/workspace";

/**
 * What the user said yes to, and what plugins keep. All of it stays on this
 * device and out of the workspace: a folder that comes from someone else can
 * bring plugins, and never one that is already on.
 */

const DATA_KEY = "ground:plugin-data";

const grant = z.object({
	/** Of the files that were agreed to. Any other files are off. */
	hash: z.string(),
	on: z.boolean(),
	permissions: z.object({
		ai: z.boolean(),
		network: z.array(z.string()),
		read: z.boolean(),
		write: z.boolean(),
	}),
	repo: z.string().nullable(),
	settings: z.record(
		z.string(),
		z.union([z.boolean(), z.number(), z.string()])
	),
});
const data = z.json();
const entries = z.record(z.string(), z.unknown());

export type Grant = z.infer<typeof grant>;

/** What is kept under `key`. An entry that cannot be read takes no other along. */
const stored = <Value>(
	key: string,
	shape: z.ZodType<Value>
): Map<string, Value> => {
	try {
		const read = entries.parse(JSON.parse(localStorage.getItem(key) ?? "{}"));
		return new Map(
			Object.entries(read).flatMap(([name, value]) => {
				const fit = shape.safeParse(value);
				return fit.success ? [[name, fit.data] as const] : [];
			})
		);
	} catch {
		return new Map();
	}
};

const store = (key: string, values: Map<string, unknown>): void => {
	if (values.size === 0) {
		localStorage.removeItem(key);
		return;
	}
	localStorage.setItem(key, JSON.stringify(Object.fromEntries(values)));
};

export const grantOf = (workspace: Workspace, id: string): Grant | null =>
	stored(storageKey(GRANTS_KEY, workspace), grant).get(id) ?? null;

/** Keeps what was agreed to for a plugin; null forgets it. */
export const saveGrant = (
	workspace: Workspace,
	id: string,
	next: Grant | null
): void => {
	const key = storageKey(GRANTS_KEY, workspace);
	const all = stored(key, grant);
	if (next) {
		all.set(id, next);
	} else {
		all.delete(id);
	}
	store(key, all);
};

/** Whether these files are the ones the user turned on. */
export const isOn = (saved: Grant | null, hash: string): boolean =>
	saved !== null && saved.on && saved.hash === hash;

const fits = (setting: Setting, value: unknown): boolean => {
	switch (setting.type) {
		case "number":
			return (
				typeof value === "number" &&
				value >= (setting.min ?? Number.NEGATIVE_INFINITY) &&
				value <= (setting.max ?? Number.POSITIVE_INFINITY)
			);
		case "select":
			return setting.options.some((option) => option.value === value);
		case "toggle":
			return typeof value === "boolean";
		default:
			return typeof value === "string";
	}
};

/** The value of every setting: what was chosen, else what the plugin starts with. */
export const settingsOf = (
	manifest: Manifest,
	saved: Grant | null
): Settings => {
	const chosen = new Map(Object.entries(saved?.settings ?? {}));
	return Object.fromEntries(
		manifest.settings.map((setting) => {
			const value = chosen.get(setting.key);
			const start =
				setting.type === "select"
					? (setting.default ?? setting.options[0]?.value ?? "")
					: setting.default;
			return [
				setting.key,
				value !== undefined && fits(setting, value) ? value : start,
			];
		})
	);
};

const dataKey = (workspace: Workspace, id: string) =>
	`${storageKey(DATA_KEY, workspace)}:${id}`;

export const readData = (workspace: Workspace, id: string, key: string): Json =>
	stored(dataKey(workspace, id), data).get(key) ?? null;

/** Keeps a value for a plugin; undefined takes it away. */
export const writeData = (
	workspace: Workspace,
	id: string,
	key: string,
	value: Json | undefined
): void => {
	const all = stored(dataKey(workspace, id), data);
	if (value === undefined) {
		all.delete(key);
	} else {
		all.set(key, value);
	}
	if (JSON.stringify([...all]).length > STORAGE_LIMIT) {
		throw new Error(
			`A plugin can keep ${STORAGE_LIMIT / 1024} KB at most on a device.`
		);
	}
	store(dataKey(workspace, id), all);
};

export const clearData = (workspace: Workspace, id: string): void =>
	localStorage.removeItem(dataKey(workspace, id));
