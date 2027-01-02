"use client";

import { compareVersions } from "@ground/plugin-api/manifest";
import type { Permissions } from "@ground/plugin-api/permissions";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { plugins } from "@/components/app-parts";
import { AddMenu } from "@/components/plugins/add-menu";
import { GithubDialog } from "@/components/plugins/github-dialog";
import { PluginItem } from "@/components/plugins/plugin-item";
import { PluginSettingsDialog } from "@/components/plugins/plugin-settings-dialog";
import { RemoveDialog } from "@/components/plugins/remove-dialog";
import { TurnOnDialog } from "@/components/plugins/turn-on-dialog";
import { nameOf, words } from "@/components/plugins/words";
import { usePart } from "@/lib/parts";
import { installPlugin, refreshPlugins, turnOff } from "@/lib/plugins/host";
import type { PluginPackage } from "@/lib/plugins/package-files";
import { fromGithub } from "@/lib/plugins/sources";
import { type PluginRow, usePlugins } from "@/lib/plugins/state";

/** A shorter wait shows nothing. */
const SLOW_MS = 150;

/** What is open over the section. It keeps its plugin while it closes. */
type Over =
	| { before: Permissions | null; kind: "turn-on"; row: PluginRow }
	| { kind: "github" }
	| { kind: "remove" | "settings"; row: PluginRow };

/** A browser says "Failed to fetch" when it is offline, which helps nobody. */
const fromRepo = async (repo: string): Promise<PluginPackage> => {
	try {
		return await fromGithub(repo);
	} catch (cause) {
		if (cause instanceof TypeError) {
			throw new Error("Could not reach GitHub. Check your connection.", {
				cause,
			});
		}
		if (cause instanceof DOMException && cause.name === "TimeoutError") {
			throw new Error("GitHub took too long to answer. Try again.", { cause });
		}
		throw cause;
	}
};

/** What a plugin that is on may do now. */
const agreed = (row: PluginRow | undefined): Permissions | null =>
	row?.on ? (row.manifest?.permissions ?? null) : null;

/**
 * Settings > Plugins (docs/design/app-ui.md, Plugins): the plugins of the open
 * workspace, each with a switch, and the three ways to add one.
 */
export function PluginsSection() {
	const { rows, unread } = usePlugins();
	const { failed } = usePart(plugins, true);
	const [adding, setAdding] = useState(false);
	/** The id of the plugin that is being updated. */
	const [updating, setUpdating] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [over, setOver] = useState<Over | null>(null);
	const [open, setOpen] = useState(false);
	const addButton = useRef<HTMLButtonElement>(null);
	const asked = useRef(0);
	const busy = adding || updating !== null;

	// A folder put in .ground/plugins by hand shows too.
	useEffect(() => {
		refreshPlugins().catch(() => undefined);
	}, []);

	// Another workspace can be open by the time a download is done.
	useEffect(
		() => () => {
			asked.current += 1;
		},
		[]
	);

	/** Says later whether this is still wanted: closing or leaving calls it off. */
	const begin = () => {
		asked.current += 1;
		const mine = asked.current;
		return () => asked.current === mine;
	};

	const onOpenChange = (next: boolean) => {
		if (!next) {
			asked.current += 1;
		}
		setOpen(next);
	};

	const show = (next: Over) => {
		setError(null);
		setOver(next);
		setOpen(true);
	};

	/** Adds a plugin, then asks whether it may run. */
	const add = async (
		found: Promise<PluginPackage>,
		repo: string | null
	): Promise<void> => {
		const wanted = begin();
		const pack = await found;
		if (!wanted()) {
			return;
		}
		const old = rows?.find(({ id }) => id === pack.manifest.id);
		const row = await installPlugin(pack, repo);
		if (row.on) {
			setOpen(false);
			toast(`${nameOf(row)} is now version ${row.manifest?.version}`);
			return;
		}
		if (wanted()) {
			const before = repo !== null && old?.repo === repo ? agreed(old) : null;
			show({ before, kind: "turn-on", row });
		}
	};

	const addPicked = async (pack: Promise<PluginPackage>) => {
		setAdding(true);
		setError(null);
		try {
			await add(pack, null);
		} catch (cause) {
			setError(words(cause));
		} finally {
			setAdding(false);
		}
	};

	const update = async (row: PluginRow, repo: string) => {
		const wanted = begin();
		setUpdating(row.id);
		setError(null);
		try {
			const pack = await fromRepo(repo);
			if (!wanted()) {
				return;
			}
			const { id, version } = pack.manifest;
			if (id !== row.id) {
				throw new Error(`${repo} now holds another plugin, ${id}.`);
			}
			const now = row.manifest?.version;
			if (now && compareVersions(version, now) <= 0) {
				toast(`${nameOf(row)} is up to date`);
				return;
			}
			const next = await installPlugin(pack, repo);
			if (row.on && !next.on) {
				show({ before: agreed(row), kind: "turn-on", row: next });
				return;
			}
			toast(`${nameOf(next)} is now version ${version}`);
		} catch (cause) {
			toast.error(words(cause));
		} finally {
			setUpdating(null);
		}
	};

	const onSwitch = (row: PluginRow, next: boolean) => {
		if (next) {
			show({ before: null, kind: "turn-on", row });
			return;
		}
		turnOff(row.id).catch((cause) => toast.error(words(cause)));
	};

	return (
		<>
			{rows === null ? <Waiting failed={failed} unread={unread} /> : null}
			{rows?.length === 0 ? (
				<p className="m-0 text-muted-foreground text-sm">
					This workspace has no plugins. They add commands and panels, and can
					do only what you allow.
				</p>
			) : null}
			{rows && rows.length > 0 ? (
				<ul className="m-0 flex list-none flex-col gap-2 p-0">
					{rows.map((row) => (
						<PluginItem
							busy={busy}
							key={row.id}
							onRemove={() => show({ kind: "remove", row })}
							onSettings={() => show({ kind: "settings", row })}
							onSwitch={(next) => onSwitch(row, next)}
							onUpdate={(repo) => update(row, repo)}
							row={row}
							updating={updating === row.id}
						/>
					))}
				</ul>
			) : null}
			<div className="flex flex-col items-start gap-3">
				<AddMenu
					adding={adding}
					button={addButton}
					disabled={busy || rows === null}
					onGithub={() => show({ kind: "github" })}
					onPick={addPicked}
				/>
				{error ? (
					<p
						className="m-0 text-destructive text-sm [overflow-wrap:anywhere]"
						role="alert"
					>
						{error}
					</p>
				) : null}
			</div>
			{over?.kind === "github" ? (
				<GithubDialog
					onAdd={(repo) => add(fromRepo(repo), repo)}
					onOpenChange={onOpenChange}
					open={open}
				/>
			) : null}
			{over?.kind === "turn-on" ? (
				<TurnOnDialog
					before={over.before}
					onOpenChange={onOpenChange}
					open={open}
					row={over.row}
				/>
			) : null}
			{over?.kind === "remove" ? (
				<RemoveDialog
					focusAfter={() =>
						rows?.some(({ id }) => id === over.row.id) || addButton.current
					}
					onOpenChange={onOpenChange}
					open={open}
					row={over.row}
				/>
			) : null}
			{over?.kind === "settings" ? (
				<PluginSettingsDialog
					key={JSON.stringify([over.row.hash, over.row.values])}
					onOpenChange={onOpenChange}
					open={open}
					row={over.row}
				/>
			) : null}
		</>
	);
}

/** Until the plugins were looked at, or when that did not work. */
function Waiting({ failed, unread }: { failed: boolean; unread: boolean }) {
	const [slow, setSlow] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setSlow(true), SLOW_MS);
		return () => clearTimeout(timer);
	}, []);
	if (failed || unread) {
		return (
			<p className="m-0 text-destructive text-sm" role="alert">
				{failed
					? "Plugins did not load. Check your connection and open the settings again."
					: "The plugins in this workspace could not be read. Close the settings and open them again."}
			</p>
		);
	}
	return slow ? (
		<p className="m-0 text-muted-foreground text-sm" role="status">
			Looking for plugins
		</p>
	) : null;
}
