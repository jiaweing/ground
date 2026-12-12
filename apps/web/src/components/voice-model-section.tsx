"use client";

import { Trash2Icon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { SecondaryButton } from "@/components/secondary-button";
import {
	cancelVoiceDownload,
	deleteVoiceModel,
	downloadVoiceModel,
	refreshVoiceModel,
	useVoice,
	VOICE_MODEL,
} from "@/lib/voice";

const megabytes = (bytes: number) =>
	Math.round(bytes / 1_000_000).toLocaleString();

/**
 * Settings > AI > Voice model (docs/design/app-ui.md, Dictation): the model
 * that writes down dictation. It downloads the first time you dictate, or here
 * ahead of time.
 */
export function VoiceModelSection() {
	const voice = useVoice();
	const busy = voice.recordingSince !== null || voice.waiting > 0;

	useEffect(() => {
		refreshVoiceModel().catch(() => undefined);
	}, []);

	// Progress in words. Beside Cancel on desktop, under the model line on a phone.
	const status = voice.downloading
		? `${megabytes(voice.downloading.loaded)} of ${megabytes(voice.downloading.total)} MB`
		: null;

	let side: ReactNode;
	if (status) {
		side = (
			<>
				<span className="hidden text-[13px] text-muted-foreground tabular-nums md:inline">
					{status}
				</span>
				{busy ? null : (
					<SecondaryButton
						className="bg-background"
						onClick={cancelVoiceDownload}
					>
						Cancel
					</SecondaryButton>
				)}
			</>
		);
	} else if (voice.downloaded) {
		side = (
			<>
				<span className="flex items-center gap-2 text-sm">
					<span className="size-1.5 rounded-full bg-brand" />
					Downloaded
				</span>
				<button
					aria-label={`Delete ${VOICE_MODEL.name}`}
					className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
					disabled={busy}
					onClick={() => {
						deleteVoiceModel().catch(() => undefined);
					}}
					type="button"
				>
					<Trash2Icon className="size-4" />
				</button>
			</>
		);
	} else {
		side = (
			<SecondaryButton className="bg-background" onClick={downloadVoiceModel}>
				Download
			</SecondaryButton>
		);
	}

	const progress = voice.downloading
		? voice.downloading.loaded / Math.max(1, voice.downloading.total)
		: 0;

	return (
		<section className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<h3 className="m-0 font-semibold text-[13px]">Voice model</h3>
				<p className="m-0 text-[13px] text-muted-foreground">
					Runs on this device. Downloads the first time you dictate.
				</p>
			</div>
			<div className="flex flex-col gap-1">
				<div
					className="relative flex min-h-14 items-center justify-between gap-3 overflow-hidden rounded-md bg-muted px-3 py-2"
					data-model="voice"
				>
					<div className="flex min-w-0 flex-col gap-0.5">
						<span className="font-medium text-sm">{VOICE_MODEL.name}</span>
						<span className="text-muted-foreground text-xs">
							{VOICE_MODEL.detail}
						</span>
						{status ? (
							<span className="text-muted-foreground text-xs tabular-nums md:hidden">
								{status}
							</span>
						) : null}
					</div>
					<div className="flex shrink-0 items-center gap-2">{side}</div>
					{voice.downloading ? (
						<span
							className="absolute bottom-0 left-0 h-0.5 bg-brand"
							style={{ width: `${Math.round(progress * 100)}%` }}
						/>
					) : null}
				</div>
				{voice.error && !busy ? (
					<p className="m-0 text-[13px] text-destructive" role="alert">
						{voice.error}
					</p>
				) : null}
			</div>
		</section>
	);
}
