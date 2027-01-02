"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { Switch } from "@ground/ui/components/switch";
import {
	MoreHorizontalIcon,
	RefreshCwIcon,
	SlidersHorizontalIcon,
	Trash2Icon,
} from "lucide-react";
import { useId } from "react";
import { nameOf } from "@/components/plugins/words";
import type { PluginRow } from "@/lib/plugins/state";

/** One plugin: its name, what is wrong with it, its switch and its menu. */
export function PluginItem({
	busy,
	onRemove,
	onSettings,
	onSwitch,
	onUpdate,
	row,
	updating,
}: {
	/** Whether any plugin is being added or updated. */
	busy: boolean;
	onRemove: () => void;
	onSettings: () => void;
	onSwitch: (on: boolean) => void;
	onUpdate: (repo: string) => void;
	row: PluginRow;
	/** Whether this one is. */
	updating: boolean;
}) {
	const { manifest, problem, repo } = row;
	const name = nameOf(row);
	const problemId = useId();
	const about = manifest
		? `${manifest.version}${manifest.author ? ` by ${manifest.author}` : ""}`
		: null;
	return (
		<li className="flex min-h-14 items-center gap-3 rounded-2xl bg-muted py-2 pr-2 pl-4">
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="truncate font-medium text-sm" title={name}>
					{name}
				</span>
				{about && !updating ? (
					<span
						className="truncate text-muted-foreground text-xs"
						title={about}
					>
						{about}
					</span>
				) : null}
				{updating ? (
					<span className="text-muted-foreground text-xs" role="status">
						Checking for an update
					</span>
				) : null}
				{problem ? (
					<span
						className="text-destructive text-xs [overflow-wrap:anywhere]"
						id={problemId}
					>
						{problem}
					</span>
				) : null}
			</div>
			{manifest ? (
				<Switch
					aria-describedby={problem ? problemId : undefined}
					aria-label={name}
					checked={row.on}
					disabled={busy}
					onCheckedChange={onSwitch}
				/>
			) : null}
			<DropdownMenu>
				{/* Never disabled: the focus comes back here while an update runs. */}
				<DropdownMenuTrigger
					aria-label={`Actions for ${name}`}
					className="tap flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
				>
					<MoreHorizontalIcon className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-max min-w-44">
					{manifest && manifest.settings.length > 0 ? (
						<DropdownMenuItem disabled={busy} onClick={onSettings}>
							<SlidersHorizontalIcon />
							Settings
						</DropdownMenuItem>
					) : null}
					{repo ? (
						<DropdownMenuItem disabled={busy} onClick={() => onUpdate(repo)}>
							<RefreshCwIcon />
							Check for update
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem
						disabled={busy}
						onClick={onRemove}
						variant="destructive"
					>
						<Trash2Icon />
						Remove
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</li>
	);
}
