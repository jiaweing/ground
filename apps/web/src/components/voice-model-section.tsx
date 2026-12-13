"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ground/ui/components/select";
import { useEffect } from "react";
import { ModelOption, ModelValue, sizeLabel } from "@/components/model-select";
import { ProgressBar } from "@/components/progress-bar";
import { SecondaryButton } from "@/components/secondary-button";
import {
	cancelVoiceDownload,
	chooseVoiceModel,
	deleteOtherVoiceModels,
	refreshVoiceModel,
	useVoice,
} from "@/lib/voice";
import {
	VOICE_MODELS,
	type VoiceModelId,
	voiceModelById,
} from "@/lib/voice-models";

const ITEMS = VOICE_MODELS.map((model) => ({
	label: model.name,
	value: model.id,
}));

/**
 * Settings > AI > Voice model (docs/design/app-ui.md, Dictation): a picker of
 * the models that write down dictation. Picking one downloads it when it is
 * missing; the one picked also downloads by itself the first time you dictate.
 */
export function VoiceModelSection() {
	const voice = useVoice();
	const dictating = voice.recordingSince !== null || voice.waiting > 0;
	const model = voiceModelById(voice.chosen);
	const downloaded = voice.downloaded.has(voice.chosen);
	const others = VOICE_MODELS.filter(
		(item) => item.id !== voice.chosen && voice.downloaded.has(item.id)
	);

	useEffect(() => {
		refreshVoiceModel().catch(() => undefined);
	}, []);

	let status: string | null = null;
	if (!(downloaded || voice.downloading)) {
		status = "Downloads the first time you dictate.";
	}

	return (
		<section className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<h3 className="m-0 font-medium text-[13px]">Voice model</h3>
				<p className="m-0 text-[13px] text-muted-foreground">
					Writes down dictation. Runs on this device.
				</p>
			</div>
			<Select
				disabled={dictating}
				items={ITEMS}
				onValueChange={(id) => {
					if (id) {
						chooseVoiceModel(id as VoiceModelId);
					}
				}}
				value={voice.chosen}
			>
				<SelectTrigger aria-label="Voice model" className="h-10">
					<SelectValue>
						{() =>
							model ? (
								<ModelValue detail={model.detail} name={model.name} />
							) : null
						}
					</SelectValue>
				</SelectTrigger>
				<SelectContent>
					{VOICE_MODELS.map((item) => (
						<SelectItem key={item.id} value={item.id}>
							<ModelOption
								detail={item.detail}
								downloaded={
									item.id !== voice.chosen && voice.downloaded.has(item.id)
								}
								name={item.name}
							/>
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{voice.downloading ? (
				<div className="flex items-center gap-3">
					<div className="flex min-w-0 flex-1 flex-col gap-1.5">
						<span className="text-muted-foreground text-xs">Downloading</span>
						<ProgressBar
							label={`Downloading ${model?.name ?? "the voice model"}`}
							value={
								voice.downloading.loaded / Math.max(1, voice.downloading.total)
							}
						/>
					</div>
					{dictating ? null : (
						<SecondaryButton onClick={cancelVoiceDownload}>
							Cancel
						</SecondaryButton>
					)}
				</div>
			) : null}
			{status ? (
				<p className="m-0 text-[13px] text-muted-foreground">{status}</p>
			) : null}
			{voice.error && !dictating ? (
				<p className="m-0 text-[13px] text-destructive" role="alert">
					{voice.error}
				</p>
			) : null}
			{others.length > 0 ? (
				<div>
					<SecondaryButton
						disabled={dictating || Boolean(voice.downloading)}
						onClick={() => {
							deleteOtherVoiceModels().catch(() => undefined);
						}}
					>
						{`Delete unused downloads (${sizeLabel(
							others.reduce((sum, item) => sum + item.size, 0)
						)})`}
					</SecondaryButton>
				</div>
			) : null}
		</section>
	);
}
