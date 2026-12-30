"use client";

import { nextSpeed, playTime } from "@ground/ui/lib/playback";
import { cn } from "@ground/ui/lib/utils";
import {
	MaximizeIcon,
	MinimizeIcon,
	PauseIcon,
	PlayIcon,
	Volume2Icon,
	VolumeXIcon,
} from "lucide-react";
import { type CSSProperties, useCallback, useRef, useState } from "react";

const BUTTON =
	"tap flex size-8 shrink-0 items-center justify-center rounded-full outline-none hover:bg-accent focus-visible:bg-accent";

/** How long the bar stays after the pointer last moved, in ms. */
const IDLE_MS = 2500;

/** One press of an arrow key: seconds to seek, and a share of the volume. */
const SEEK_STEP = 5;
const VOLUME_STEP = 0.1;

/** Further than any video: a recording without a length finds its end there. */
const PAST_THE_END = 1e7;

/** The video element of an iPhone, which alone can go full screen there. */
type PhoneVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const clamp = (value: number, max: number): number =>
	Math.min(Math.max(value, 0), max);

const togglePlay = (video: HTMLVideoElement) => {
	if (video.paused) {
		// Refused when the browser wants a click first: the button stays "Play".
		video.play().catch(() => undefined);
	} else {
		video.pause();
	}
};

const seekTo = (video: HTMLVideoElement, seconds: number) => {
	if (Number.isFinite(video.duration)) {
		video.currentTime = clamp(seconds, video.duration);
	}
};

const setVolume = (video: HTMLVideoElement, volume: number) => {
	video.volume = clamp(volume, 1);
	video.muted = video.volume === 0;
};

const toggleFull = (frame: HTMLElement, video: PhoneVideo) => {
	if (document.fullscreenElement) {
		document.exitFullscreen().catch(() => undefined);
	} else if (frame.requestFullscreen) {
		frame.requestFullscreen().catch(() => undefined);
	} else {
		video.webkitEnterFullscreen?.();
	}
};

const toggleSound = (video: HTMLVideoElement): void => {
	if (video.muted || video.volume === 0) {
		video.muted = false;
		video.volume ||= 1;
	} else {
		video.muted = true;
	}
};

/** What a key does, or null when the player leaves it alone. */
const keyAction = (
	key: string,
	frame: HTMLElement,
	video: HTMLVideoElement
): (() => void) | null => {
	switch (key.toLowerCase()) {
		case " ":
		case "k":
			return () => togglePlay(video);
		case "arrowleft":
			return () => seekTo(video, video.currentTime - SEEK_STEP);
		case "arrowright":
			return () => seekTo(video, video.currentTime + SEEK_STEP);
		case "arrowup":
			return () => setVolume(video, video.volume + VOLUME_STEP);
		case "arrowdown":
			return () => setVolume(video, video.volume - VOLUME_STEP);
		case "home":
			return () => seekTo(video, 0);
		case "end":
			return () => seekTo(video, video.duration);
		case "m":
			return () => toggleSound(video);
		case "f":
			return () => toggleFull(frame, video);
		default:
			return null;
	}
};

/** The line of a slider: filled up to `share`, 4 px in a taller hit area. */
const lineStyle = (share: number): CSSProperties => ({
	backgroundImage: `linear-gradient(to right, var(--foreground) ${share * 100}%, color-mix(in oklab, var(--foreground) 20%, transparent) ${share * 100}%)`,
});

const SLIDER =
	"h-8 min-w-0 cursor-pointer appearance-none rounded-full bg-[length:100%_4px] bg-center bg-no-repeat outline-none [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground focus-visible:[&::-moz-range-thumb]:scale-150 focus-visible:[&::-webkit-slider-thumb]:scale-150";

/**
 * How long the video is, and `measuring` while that is being found out: a
 * recording says it only once its end was looked for.
 */
function useLength() {
	const measuring = useRef<boolean>(false);
	const [duration, setDuration] = useState(0);
	const onLength = (element: HTMLVideoElement) => {
		if (Number.isFinite(element.duration)) {
			setDuration(element.duration);
			if (measuring.current) {
				measuring.current = false;
				element.currentTime = 0;
			}
		} else if (!measuring.current) {
			measuring.current = true;
			element.currentTime = PAST_THE_END;
		}
	};
	return { duration, measuring, onLength };
}

function PlayButton({
	onClick,
	playing,
}: {
	onClick: () => void;
	playing: boolean;
}) {
	const Icon = playing ? PauseIcon : PlayIcon;
	return (
		<button
			aria-label={playing ? "Pause" : "Play"}
			className={BUTTON}
			data-control="button"
			onClick={onClick}
			type="button"
		>
			<Icon className="size-4 fill-current" />
		</button>
	);
}

/**
 * A video with Ground's own controls (docs/design/app-ui.md, Pictures and
 * videos in a page). Keys work while the focus is in it: space plays, the
 * arrows seek and set the volume, M mutes and F goes full screen.
 */
export function VideoPlayer({
	label,
	onFail,
	src,
}: {
	label: string;
	/** The browser cannot play it. */
	onFail?: () => void;
	src: string;
}) {
	const frame = useRef<HTMLDivElement | null>(null);
	const video = useRef<HTMLVideoElement>(null);
	const { duration, measuring, onLength } = useLength();
	const [playing, setPlaying] = useState(false);
	const [started, setStarted] = useState(false);
	const [time, setTime] = useState(0);
	const [sound, setSound] = useState({ muted: false, volume: 1 });
	const [speed, setSpeed] = useState(1);
	const [full, setFull] = useState(false);
	const [idle, setIdle] = useState(false);

	const withVideo = (act: (element: HTMLVideoElement) => void) => () => {
		if (video.current) {
			act(video.current);
		}
	};

	// Its own listeners, before the editor around it sees a key or a press.
	const attach = useCallback((element: HTMLDivElement) => {
		frame.current = element;
		let timer: number | undefined;
		const wake = () => {
			setIdle(false);
			window.clearTimeout(timer);
			timer = window.setTimeout(() => setIdle(true), IDLE_MS);
		};
		const onKey = (event: KeyboardEvent) => {
			const { current } = video;
			const { key, target } = event;
			const others = event.ctrlKey || event.metaKey || event.altKey;
			if (!current || others || key === "Tab" || key === "Escape") {
				return;
			}
			event.stopPropagation();
			wake();
			const { control } = (target as HTMLElement).dataset;
			const press = key === " " || key === "Enter";
			// A button's own press, and the arrows of the volume slider.
			if (control === "button" ? press : control === "volume" && !press) {
				return;
			}
			const action = keyAction(key, element, current);
			if (action) {
				event.preventDefault();
				action();
			}
		};
		const onFull = () => setFull(document.fullscreenElement === element);
		const rest = () => setIdle(true);
		element.addEventListener("keydown", onKey);
		element.addEventListener("pointermove", wake);
		element.addEventListener("pointerdown", wake);
		element.addEventListener("pointerleave", rest);
		document.addEventListener("fullscreenchange", onFull);
		return () => {
			window.clearTimeout(timer);
			element.removeEventListener("keydown", onKey);
			element.removeEventListener("pointermove", wake);
			element.removeEventListener("pointerdown", wake);
			element.removeEventListener("pointerleave", rest);
			document.removeEventListener("fullscreenchange", onFull);
			frame.current = null;
		};
	}, []);

	const silent = sound.muted || sound.volume === 0;
	const hidden = playing && idle;
	return (
		<div
			aria-label={label}
			className={cn(
				"relative flex w-fit min-w-60 max-w-full items-center justify-center overflow-hidden rounded-xl bg-black",
				full && "size-full rounded-none",
				full && hidden && "cursor-none"
			)}
			data-slot="video-player"
			data-state={playing ? "playing" : "paused"}
			ref={attach}
			role="group"
		>
			{/* biome-ignore lint/a11y/useMediaCaption: user files carry no caption track */}
			<video
				className={cn(
					"block max-w-full",
					full ? "size-full object-contain" : "max-h-[80vh]"
				)}
				onDurationChange={({ currentTarget }) => onLength(currentTarget)}
				onError={onFail}
				onLoadedMetadata={({ currentTarget }) => onLength(currentTarget)}
				onPause={() => setPlaying(false)}
				onPlay={() => {
					setPlaying(true);
					setStarted(true);
				}}
				onRateChange={({ currentTarget }) =>
					setSpeed(currentTarget.playbackRate)
				}
				onTimeUpdate={({ currentTarget }) => {
					if (!measuring.current) {
						setTime(currentTarget.currentTime);
					}
				}}
				onVolumeChange={({ currentTarget }) =>
					setSound({
						muted: currentTarget.muted,
						volume: currentTarget.volume,
					})
				}
				playsInline
				preload="metadata"
				ref={video}
				src={src}
			/>
			<button
				aria-label={playing ? "Pause the video" : "Play the video"}
				className="absolute inset-0 flex items-center justify-center outline-none print:hidden"
				data-control="button"
				onClick={withVideo(togglePlay)}
				onDoubleClick={withVideo((element) => {
					if (frame.current) {
						toggleFull(frame.current, element);
					}
				})}
				tabIndex={-1}
				type="button"
			>
				{started ? null : (
					<span className="flex size-14 items-center justify-center rounded-full bg-popover text-popover-foreground shadow-float">
						<PlayIcon className="ml-0.5 size-6 fill-current" />
					</span>
				)}
			</button>
			<div
				className={cn(
					"@container absolute inset-x-2 bottom-2 transition-opacity duration-150 ease-out print:hidden",
					hidden &&
						"pointer-events-none opacity-0 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100"
				)}
				data-slot="video-bar"
			>
				<div className="flex h-11 items-center gap-1 rounded-full bg-popover px-1.5 text-popover-foreground text-sm shadow-float">
					<PlayButton onClick={withVideo(togglePlay)} playing={playing} />
					<span className="whitespace-nowrap px-1 text-xs tabular-nums">
						{playTime(time)}
						<span className="@md:inline hidden text-muted-foreground">
							{` / ${playTime(duration)}`}
						</span>
					</span>
					<input
						aria-label="Seek"
						aria-valuetext={`${playTime(time)} of ${playTime(duration)}`}
						className={cn(SLIDER, "flex-1")}
						data-control="seek"
						max={duration || 1}
						min={0}
						onChange={(event) => {
							const seconds = Number(event.target.value);
							withVideo((element) => seekTo(element, seconds))();
							setTime(seconds);
						}}
						step="any"
						style={lineStyle(duration > 0 ? Math.min(time / duration, 1) : 0)}
						type="range"
						value={Math.min(time, duration || 1)}
					/>
					<button
						aria-label={silent ? "Sound on" : "Mute"}
						className={BUTTON}
						data-control="button"
						onClick={withVideo(toggleSound)}
						type="button"
					>
						{silent ? (
							<VolumeXIcon className="size-4" />
						) : (
							<Volume2Icon className="size-4" />
						)}
					</button>
					<input
						aria-label="Volume"
						aria-valuetext={`${Math.round((silent ? 0 : sound.volume) * 100)}%`}
						className={cn(SLIDER, "@md:block hidden w-16")}
						data-control="volume"
						max={1}
						min={0}
						onChange={(event) => {
							const volume = Number(event.target.value);
							withVideo((element) => setVolume(element, volume))();
						}}
						step={0.05}
						style={lineStyle(silent ? 0 : sound.volume)}
						type="range"
						value={silent ? 0 : sound.volume}
					/>
					<button
						aria-label={`Speed, now ${speed} times`}
						className="tap h-8 min-w-11 shrink-0 rounded-full px-1.5 text-xs tabular-nums outline-none hover:bg-accent focus-visible:bg-accent"
						data-control="button"
						onClick={withVideo((element) => {
							element.playbackRate = nextSpeed(element.playbackRate);
						})}
						title="Speed"
						type="button"
					>
						{speed}×
					</button>
					<button
						aria-label={full ? "Leave full screen" : "Full screen"}
						className={BUTTON}
						data-control="button"
						onClick={withVideo((element) => {
							if (frame.current) {
								toggleFull(frame.current, element);
							}
						})}
						type="button"
					>
						{full ? (
							<MinimizeIcon className="size-4" />
						) : (
							<MaximizeIcon className="size-4" />
						)}
					</button>
				</div>
			</div>
		</div>
	);
}
