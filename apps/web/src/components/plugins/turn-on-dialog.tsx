"use client";

import {
	type Permissions,
	permissionLines,
} from "@ground/plugin-api/permissions";
import {
	Choice,
	type Opens,
	SmallDialog,
} from "@/components/plugins/small-dialog";
import { nameOf } from "@/components/plugins/words";
import { turnOn } from "@/lib/plugins/host";
import type { PluginRow } from "@/lib/plugins/state";

/** Shows what the plugin asks for. Only the files these lines came from are turned on. */
export function TurnOnDialog({
	before,
	onOpenChange,
	open,
	row,
}: Opens & {
	/** What the version that was on before an update could do. */
	before: Permissions | null;
	row: PluginRow;
}) {
	const { hash, id, manifest, repo } = row;
	if (!(hash && manifest)) {
		return null;
	}
	const { author, description, permissions, version } = manifest;
	const sends = permissions.read && permissions.network.length > 0;
	return (
		<SmallDialog
			description="What this plugin asks for"
			onOpenChange={onOpenChange}
			open={open}
			title={`Turn on ${nameOf(row)}?`}
		>
			<div className="flex flex-col gap-1 text-sm [overflow-wrap:anywhere]">
				{description ? <p className="m-0">{description}</p> : null}
				<p className="m-0 text-muted-foreground">
					Version {version}
					{author ? ` by ${author}` : ""}
					{repo ? `, from github.com/${repo}` : ""}
				</p>
			</div>
			<Asked before={before} permissions={permissions} />
			{sends ? (
				<p className="m-0 text-muted-foreground text-sm">
					It can send what is on your pages to these addresses. Turn it on only
					if you trust who made it.
				</p>
			) : null}
			<Choice
				action={() => turnOn(id, hash)}
				label="Turn on"
				onOpenChange={onOpenChange}
			/>
		</SmallDialog>
	);
}

/** What it asks for, with what an update adds on its own and first. */
function Asked({
	before,
	permissions,
}: {
	before: Permissions | null;
	permissions: Permissions;
}) {
	// A manifest can name the same host twice.
	const lines = [...new Set(permissionLines(permissions))];
	if (lines.length === 0) {
		return (
			<p className="m-0 text-sm">
				It asks for nothing: it cannot read your pages or connect to the
				internet.
			</p>
		);
	}
	const had = new Set(before ? permissionLines(before) : lines);
	const added = lines.filter((line) => !had.has(line));
	if (added.length === 0) {
		return <Lines label="It asks to:" lines={lines} />;
	}
	const kept = lines.filter((line) => had.has(line));
	return (
		<>
			<p className="m-0 text-sm">
				This version asks for more than the one before. It stays off until you
				turn it on.
			</p>
			<Lines label="New:" lines={added} />
			{kept.length > 0 ? <Lines label="As before:" lines={kept} /> : null}
		</>
	);
}

function Lines({ label, lines }: { label: string; lines: string[] }) {
	return (
		<div className="flex flex-col gap-2 text-sm">
			<p className="m-0">{label}</p>
			<ul className="m-0 flex list-disc flex-col gap-1 pl-5">
				{lines.map((line) => (
					<li className="[overflow-wrap:anywhere]" key={line}>
						{line}
					</li>
				))}
			</ul>
		</div>
	);
}
