"use client";

import { cn } from "@ground/ui/lib/utils";
import { LoaderCircleIcon, MicIcon, SquareIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
	cancelDictation,
	canDictate,
	discardDictation,
	retryDictation,
	startDictation,
	stopDictation,
	useVoice,
	type VoiceState,
} from "@/lib/voice";

const megabytes = (bytes: number) =>
	Math.round(bytes / 1_000_000).toLocaleString();

const clock = (since: number, now: number) => {
	const seconds = Math.max(0, Math.floor((now - since) / 1000));
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** True once mounted in a browser that can record audio. */
export function useCanDictate(): boolean {
	const [can, setCan] = useState(false);
	useEffect(() => setCan(canDictate()), []);
	return can;
}

/** Starts dictation, or stops it while recording. */
export const toggleDictation = (recording: boolean): void => {
	if (recording) {
		stopDictation();
	} else {
		startDictation().catch(() => undefined);
	}
};

/** The microphone in the page's top bar. */
export function DictateButton() {
	const { recordingSince } = useVoice();
	const recording = recordingSince !== null;
	const label = recording ? "Stop dictation" : "Dictate";
	return (
		<button
			aria-label={label}
			aria-pressed={recording}
			className={cn(
				"flex size-9 shrink-0 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:bg-accent md:size-7",
				recording
					? "text-destructive"
					: "text-muted-foreground/70 hover:text-foreground focus-visible:text-foreground"
			)}
			onClick={() => toggleDictation(recording)}
			title={label}
			type="button"
		>
			<MicIcon className="size-4" />
		</button>
	);
}

const pill =
	"h-8 shrink-0 rounded-full px-3 font-medium text-sm disabled:opacity-50";

function BarStatus({ now, voice }: { now: number; voice: VoiceState }) {
	if (voice.recordingSince !== null) {
		return (
			<>
				<span className="size-2 shrink-0 animate-pulse rounded-full bg-destructive" />
				<span className="shrink-0 tabular-nums">
					{clock(voice.recordingSince, now)}
				</span>
				{voice.downloading ? (
					<span className="min-w-0 truncate text-[13px] text-muted-foreground tabular-nums">
						Voice model {megabytes(voice.downloading.loaded)} of{" "}
						{megabytes(voice.downloading.total)} MB
					</span>
				) : null}
			</>
		);
	}
	if (voice.error) {
		return (
			<span className="min-w-0 truncate" title={voice.error}>
				The voice model could not load
			</span>
		);
	}
	return (
		<>
			<LoaderCircleIcon className="size-4 shrink-0 animate-spin text-muted-foreground" />
			<span className="min-w-0 truncate tabular-nums">
				{voice.downloading
					? `Getting the voice model, ${megabytes(voice.downloading.loaded)} of ${megabytes(voice.downloading.total)} MB`
					: "Writing it down"}
			</span>
		</>
	);
}

function BarActions({ voice }: { voice: VoiceState }) {
	if (voice.recordingSince !== null) {
		return (
			<>
				<button
					className={cn(
						pill,
						"flex items-center gap-1.5 bg-foreground text-background hover:bg-foreground/90"
					)}
					onClick={stopDictation}
					type="button"
				>
					<SquareIcon className="size-3 fill-current" />
					Stop
				</button>
				<button
					aria-label="Cancel dictation"
					className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
					onClick={cancelDictation}
					title="Cancel dictation"
					type="button"
				>
					<XIcon className="size-4" />
				</button>
			</>
		);
	}
	if (voice.error) {
		return (
			<>
				<button
					className={cn(
						pill,
						"bg-foreground text-background hover:bg-foreground/90"
					)}
					onClick={retryDictation}
					type="button"
				>
					Try again
				</button>
				<button
					className={cn(pill, "bg-muted hover:bg-accent")}
					onClick={discardDictation}
					type="button"
				>
					Discard
				</button>
			</>
		);
	}
	return null;
}

/**
 * The dictation bar (docs/design/app-ui.md, Dictation): the recording time
 * while recording, the voice model download alongside it, then "Writing it
 * down" until the words are in the page.
 */
export function DictationBar() {
	const voice = useVoice();
	const [now, setNow] = useState(() => Date.now());
	const recording = voice.recordingSince !== null;
	const shown = recording || voice.waiting > 0;

	useEffect(() => {
		if (!recording) {
			return;
		}
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(timer);
	}, [recording]);

	// Leaving the page would lose what is not written down yet.
	useEffect(() => {
		if (!shown) {
			return;
		}
		const warn = (event: BeforeUnloadEvent) => {
			event.preventDefault();
		};
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [shown]);

	if (!shown) {
		return null;
	}
	const actions = recording || voice.error !== null;
	return (
		<div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 pb-[env(safe-area-inset-bottom)]">
			<div
				aria-label="Dictation"
				aria-live="polite"
				className={cn(
					"pointer-events-auto flex h-11 min-w-0 max-w-full items-center gap-2.5 rounded-full bg-popover pl-4 text-popover-foreground text-sm shadow-lg ring-1 ring-foreground/10",
					actions ? "pr-1.5" : "pr-4"
				)}
				data-slot="dictation-bar"
				role="status"
			>
				<BarStatus now={now} voice={voice} />
				{actions ? (
					<span className="flex shrink-0 items-center gap-1 pl-1">
						<BarActions voice={voice} />
					</span>
				) : null}
			</div>
		</div>
	);
}
