"use client";

import { Dialog } from "@ground/ui/components/dialog";
import { Trash2Icon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { SecondaryButton } from "@/components/secondary-button";
import { PRESETS, type SearchPreset } from "@/lib/search-models";
import {
	cancelJob,
	deleteModel,
	downloadModel,
	rebuildIndex,
	refreshDownloaded,
	type SearchModelState,
	switchModel,
	useSearchModel,
} from "@/lib/semantic";
import type { Workspace } from "@/lib/workspace";

const megabytes = (bytes: number) =>
	Math.round(bytes / 1_000_000).toLocaleString();

/**
 * Settings > AI > Search model (docs/design/app-ui.md, AI settings): the four
 * presets, each downloaded once into this browser and run on WebAssembly.
 */
export function SearchModelSection({ workspace }: { workspace: Workspace }) {
	const state = useSearchModel();
	const [confirm, setConfirm] = useState(false);

	useEffect(() => {
		refreshDownloaded().catch(() => undefined);
	}, []);

	return (
		<section className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<h3 className="m-0 font-semibold text-[13px]">Search model</h3>
				<p className="m-0 text-[13px] text-muted-foreground">
					Finds pages by meaning. Runs on this device.
				</p>
			</div>
			<div className="flex flex-col gap-2">
				{PRESETS.map((preset) => (
					<ModelRow
						key={preset.id}
						preset={preset}
						state={state}
						workspace={workspace}
					/>
				))}
			</div>
			{state.active ? (
				<div>
					<SecondaryButton
						disabled={Boolean(state.indexing || state.downloading)}
						onClick={() => setConfirm(true)}
					>
						Rebuild index
					</SecondaryButton>
				</div>
			) : null}
			<Dialog
				className="md:w-[400px]"
				description="Read every page again with the search model"
				onOpenChange={setConfirm}
				open={confirm}
				title="Rebuild index"
			>
				<div className="flex flex-col gap-4 p-5">
					<div className="flex flex-col gap-1">
						<h2 className="m-0 font-semibold text-base">
							Rebuild the search index?
						</h2>
						<p className="m-0 text-muted-foreground text-sm">
							Ground reads every page again. Search by meaning finds less until
							it finishes.
						</p>
					</div>
					<div className="flex justify-end gap-2">
						<SecondaryButton onClick={() => setConfirm(false)}>
							Cancel
						</SecondaryButton>
						<button
							className="h-8 rounded-md bg-destructive px-3 font-medium text-sm text-white hover:bg-destructive/90"
							onClick={() => {
								setConfirm(false);
								rebuildIndex(workspace);
							}}
							type="button"
						>
							Rebuild
						</button>
					</div>
				</div>
			</Dialog>
		</section>
	);
}

function ModelRow({
	preset,
	state,
	workspace,
}: {
	preset: SearchPreset;
	state: SearchModelState;
	workspace: Workspace;
}) {
	const downloading =
		state.downloading?.id === preset.id ? state.downloading : null;
	const indexing = state.indexing?.id === preset.id ? state.indexing : null;
	const busy = Boolean(state.downloading || state.indexing);
	const inUse = state.active === preset.id && !indexing;
	const downloaded = state.downloaded.has(preset.id);
	const error = state.error?.id === preset.id ? state.error.message : null;
	const total = downloading?.total ?? indexing?.total ?? 0;
	const progress =
		total > 0 ? (downloading?.loaded ?? indexing?.done ?? 0) / total : 0;

	// Progress in words. Beside Cancel on desktop; on a phone the row is too
	// narrow for both, so it goes under the model line.
	let status: string | null = null;
	if (downloading) {
		status = `${megabytes(downloading.loaded)} of ${megabytes(downloading.total)} MB`;
	} else if (indexing) {
		status = indexing.total
			? `Indexing ${indexing.done.toLocaleString()} of ${indexing.total.toLocaleString()} pages`
			: "Starting";
	}

	let side: ReactNode;
	if (status) {
		side = (
			<>
				<span className="hidden text-[13px] text-muted-foreground tabular-nums md:inline">
					{status}
				</span>
				<SecondaryButton className="bg-background" onClick={cancelJob}>
					Cancel
				</SecondaryButton>
			</>
		);
	} else if (inUse) {
		side = (
			<span className="flex items-center gap-2 text-sm">
				<span className="size-1.5 rounded-full bg-brand" />
				In use
			</span>
		);
	} else if (downloaded) {
		side = (
			<>
				<SecondaryButton
					className="bg-background"
					disabled={busy}
					onClick={() => switchModel(preset.id, workspace)}
				>
					Use
				</SecondaryButton>
				<button
					aria-label={`Delete ${preset.name}`}
					className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
					disabled={busy}
					onClick={() => deleteModel(preset.id)}
					type="button"
				>
					<Trash2Icon className="size-4" />
				</button>
			</>
		);
	} else {
		side = (
			<SecondaryButton
				className="bg-background"
				disabled={busy}
				onClick={() => downloadModel(preset.id)}
			>
				Download
			</SecondaryButton>
		);
	}

	return (
		<div className="flex flex-col gap-1">
			<div
				className="relative flex min-h-14 items-center justify-between gap-3 overflow-hidden rounded-md bg-muted px-3 py-2"
				data-model={preset.id}
			>
				<div className="flex min-w-0 flex-col gap-0.5">
					<span className="font-medium text-sm">{preset.name}</span>
					<span className="text-muted-foreground text-xs">{preset.detail}</span>
					{status ? (
						<span className="text-muted-foreground text-xs tabular-nums md:hidden">
							{status}
						</span>
					) : null}
				</div>
				<div className="flex shrink-0 items-center gap-2">{side}</div>
				{downloading || indexing ? (
					<span
						className="absolute bottom-0 left-0 h-0.5 bg-brand"
						style={{ width: `${Math.round(progress * 100)}%` }}
					/>
				) : null}
			</div>
			{error ? (
				<p className="m-0 text-[13px] text-destructive" role="alert">
					{error}
				</p>
			) : null}
		</div>
	);
}
