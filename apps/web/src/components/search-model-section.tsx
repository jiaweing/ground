"use client";

import { Dialog } from "@ground/ui/components/dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ground/ui/components/select";
import { useEffect, useState } from "react";
import { ModelOption, ModelValue, sizeLabel } from "@/components/model-select";
import { ProgressBar } from "@/components/progress-bar";
import { SecondaryButton } from "@/components/secondary-button";
import { PRESETS, type PresetId, presetById } from "@/lib/search-models";
import {
	cancelJob,
	chooseModel,
	deleteOtherModels,
	rebuildIndex,
	refreshDownloaded,
	useSearchModel,
} from "@/lib/semantic";
import type { Workspace } from "@/lib/workspace";

const ITEMS = PRESETS.map((preset) => ({
	label: preset.name,
	value: preset.id,
}));

/**
 * Settings > AI > Search model (docs/design/app-ui.md, AI settings): a picker
 * of the four presets. Picking one downloads it into this browser when it is
 * missing, indexes the workspace with it and puts it in use.
 */
export function SearchModelSection({ workspace }: { workspace: Workspace }) {
	const state = useSearchModel();
	const [confirm, setConfirm] = useState(false);

	useEffect(() => {
		refreshDownloaded().catch(() => undefined);
	}, []);

	const busy = state.downloading ?? state.indexing;
	const shown = busy?.id ?? state.active;
	const preset = presetById(shown);
	const error = state.error ? state.error.message : null;
	const others = PRESETS.filter(
		(item) => item.id !== state.active && state.downloaded.has(item.id)
	);

	let progress: { label: string; status: string | null; value: number } | null =
		null;
	if (state.downloading) {
		progress = {
			label: `Downloading ${preset?.name ?? "the search model"}`,
			status: "Downloading",
			value: state.downloading.loaded / Math.max(1, state.downloading.total),
		};
	} else if (state.indexing) {
		const { done, total } = state.indexing;
		progress = {
			label: `Indexing with ${preset?.name ?? "the search model"}`,
			status: total
				? `Indexing ${done.toLocaleString()} of ${total.toLocaleString()} pages`
				: "Starting",
			value: total ? done / total : 0,
		};
	}

	return (
		<section className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<h3 className="m-0 font-medium text-[13px]">Search model</h3>
				<p className="m-0 text-[13px] text-muted-foreground">
					Finds pages by meaning. Runs on this device; a new pick downloads
					once.
				</p>
			</div>
			<Select
				disabled={Boolean(busy)}
				items={ITEMS}
				onValueChange={(id) => {
					if (id) {
						chooseModel(id as PresetId, workspace);
					}
				}}
				value={shown}
			>
				<SelectTrigger aria-label="Search model" className="h-10">
					<SelectValue placeholder="Pick a model">
						{() =>
							preset ? (
								<ModelValue detail={preset.detail} name={preset.name} />
							) : null
						}
					</SelectValue>
				</SelectTrigger>
				<SelectContent>
					{PRESETS.map((item) => (
						<SelectItem key={item.id} value={item.id}>
							<ModelOption
								detail={item.detail}
								downloaded={
									item.id !== state.active && state.downloaded.has(item.id)
								}
								name={item.name}
							/>
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{progress ? (
				<div className="flex items-center gap-3">
					<div className="flex min-w-0 flex-1 flex-col gap-1.5">
						<span className="text-muted-foreground text-xs tabular-nums">
							{progress.status}
						</span>
						<ProgressBar label={progress.label} value={progress.value} />
					</div>
					<SecondaryButton onClick={cancelJob}>Cancel</SecondaryButton>
				</div>
			) : null}
			{error ? (
				<p className="m-0 text-[13px] text-destructive" role="alert">
					{error}
				</p>
			) : null}
			{state.active || others.length > 0 ? (
				<div className="flex flex-wrap items-center gap-2">
					{state.active ? (
						<SecondaryButton
							disabled={Boolean(busy)}
							onClick={() => setConfirm(true)}
						>
							Rebuild index
						</SecondaryButton>
					) : null}
					{others.length > 0 ? (
						<SecondaryButton
							disabled={Boolean(busy)}
							onClick={() => {
								deleteOtherModels().catch(() => undefined);
							}}
						>
							{`Delete unused downloads (${sizeLabel(
								others.reduce((sum, item) => sum + item.size, 0)
							)})`}
						</SecondaryButton>
					) : null}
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
						<h2 className="m-0 font-medium text-base">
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
							className="tap-h h-8 rounded-full bg-destructive px-3 font-medium text-sm text-white hover:bg-destructive/90"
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
