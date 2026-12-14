"use client";

/*
 * Download Button, adapted from beUI
 * (https://beui.dev/micro-interactions/download-button,
 * https://github.com/starc007/ui-components).
 *
 * Changes for Ground (docs/design/app-ui.md): fills instead of a border and a
 * focus ring, the fill in `--brand` like every other progress bar, a primary
 * and a secondary look, no sound or translation provider, no demo fill (the
 * button only moves for real progress), the percentage only once progress is
 * measured, and a "Download started" state for files the browser downloads
 * itself, whose progress a page cannot see.
 *
 * MIT License
 *
 * Copyright (c) 2026 Saurabh Chauhan
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import {
	EASE_IN,
	EASE_OUT,
	SPRING_GLIDE,
	SPRING_PRESS,
	SPRING_SWAP,
	TextMorph,
} from "@ground/ui/components/text-morph";
import { cn } from "@ground/ui/lib/utils";
import {
	AnimatePresence,
	type AnimationPlaybackControls,
	animate,
	type HTMLMotionProps,
	type MotionValue,
	motion,
	useMotionTemplate,
	useMotionValue,
	useReducedMotion,
	useSpring,
	useTransform,
} from "motion/react";
import { useEffect, useRef, useState } from "react";

export interface DownloadButtonLabels {
	download: string;
	downloaded: string;
	downloading: string;
	progress: string;
	/** For a file the browser downloads itself. */
	started: string;
}

const LABELS: DownloadButtonLabels = {
	download: "Download",
	downloaded: "Downloaded",
	downloading: "Downloading",
	progress: "Download progress",
	started: "Download started",
};

type Phase = "done" | "idle" | "started" | "working";

/**
 * Where the file comes from. `onDownload` makes the file in the page and
 * reports real progress from 0 to 1. `href` is a file the browser downloads
 * itself, which a page cannot measure, so the button only says it started; a
 * function finds the address when pressed.
 */
type Source =
	| {
			href: string | (() => Promise<string>);
			onDownload?: never;
	  }
	| {
			href?: never;
			onDownload: (report: (progress: number) => void) => unknown;
	  };

export type DownloadButtonProps = Omit<
	HTMLMotionProps<"button">,
	"children" | "onChange" | "onClick"
> &
	Source & {
		labels?: Partial<DownloadButtonLabels>;
		/** Primary is ink, for the one action of a dialog; secondary is a 5% fill. */
		variant?: "primary" | "secondary";
		/** The pill's width in px. */
		width?: number;
	};

// The badge the pill folds into when a measured download is done.
const ROUND = 36;
const WIDE = 192;
// The badge holds this long before it opens back into the button.
const DONE_MS = 1300;
// "Download started" stays this long.
const STARTED_MS = 4000;
// One stripe period, in px: the stripe layer slides this far per loop.
const STRIPE = 16;

const EXIT = { duration: 0.14, ease: EASE_OUT } as const;
const FADE = { duration: 0.16, ease: EASE_OUT } as const;
const DRAW = { delay: 0.22, duration: 0.32, ease: EASE_OUT } as const;
const POP = { ...SPRING_PRESS, delay: 0.18 } as const;
// While it works, an arrow keeps dropping into the tray.
const DROP = {
	duration: 0.9,
	ease: EASE_IN,
	repeat: Number.POSITIVE_INFINITY,
} as const;
// The stripes drift evenly; easing would make them pulse.
const DRIFT = {
	duration: 0.7,
	ease: "linear",
	repeat: Number.POSITIVE_INFINITY,
} as const;
const INSTANT = { duration: 0 };

const LOOK = {
	primary:
		"bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:bg-primary/90",
	secondary:
		"bg-foreground/5 text-foreground hover:bg-foreground/10 focus-visible:bg-foreground/10",
} as const;

/** Hands a file to the browser's own download, which keeps its progress. */
const handOff = (url: string) => {
	const link = document.createElement("a");
	link.href = url;
	link.rel = "noopener";
	link.download = "";
	document.body.append(link);
	link.click();
	link.remove();
};

const labelFor = (phase: Phase, labels: DownloadButtonLabels): string => {
	switch (phase) {
		case "working":
			return labels.downloading;
		case "done":
			return labels.downloaded;
		case "started":
			return labels.started;
		default:
			return labels.download;
	}
};

function ArrowIcon({ dropping }: { dropping: boolean }) {
	return (
		<svg
			aria-hidden="true"
			className="size-4 shrink-0 overflow-hidden"
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={2}
			viewBox="0 0 24 24"
		>
			<path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
			<motion.g
				animate={
					dropping
						? { opacity: [0, 1, 0], y: [-12, 0, 3] }
						: { opacity: 1, y: 0 }
				}
				initial={false}
				transition={dropping ? { ...DROP, times: [0, 0.6, 1] } : SPRING_PRESS}
			>
				<path d="M12 3v11" />
				<path d="M7.5 9.5L12 14l4.5-4.5" />
			</motion.g>
		</svg>
	);
}

function CheckIcon({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={cn("size-4 shrink-0", className)}
			fill="none"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={2.5}
			viewBox="0 0 24 24"
		>
			<path d="M4.5 12.5l5 5L19.5 7" />
		</svg>
	);
}

/**
 * The label and icon. It is drawn twice, identically: on the button, and in
 * the light colour on the fill, clipped to the progress, so where the fill
 * has reached the light copy shows.
 */
function Content({
	label,
	onFill,
	percent,
	phase,
	reduce,
}: {
	label: string;
	onFill: boolean;
	percent: number | null;
	phase: Phase;
	reduce: boolean;
}) {
	const done = phase === "done";
	const working = phase === "working";
	return (
		<motion.span
			animate={{ opacity: done ? 0 : 1, scale: done && !reduce ? 0.9 : 1 }}
			aria-hidden={onFill || undefined}
			className="flex items-center justify-center gap-2 whitespace-nowrap"
			initial={false}
			transition={done ? FADE : { ...FADE, delay: 0.12 }}
		>
			{phase === "started" ? (
				<CheckIcon className={onFill ? undefined : "text-brand"} />
			) : (
				<ArrowIcon dropping={working && !reduce} />
			)}
			<span className="inline-flex items-center gap-1">
				<TextMorph>{label}</TextMorph>
				{working && percent !== null ? (
					// A fixed slot, so the label never shifts as the number grows.
					<motion.span
						animate={{ opacity: 1 }}
						className="inline-block w-[4ch] text-left tabular-nums"
						initial={{ opacity: 0 }}
						transition={FADE}
					>
						{percent}%
					</motion.span>
				) : null}
			</span>
		</motion.span>
	);
}

/** Stripes drifting across the fill while it works, and its bright leading edge. */
function Sweep({
	edgeX,
	reduce,
	working,
}: {
	edgeX: MotionValue<string>;
	reduce: boolean;
	working: boolean;
}) {
	return (
		<>
			{reduce ? null : (
				<motion.span
					animate={
						working ? { opacity: 1, x: [0, -STRIPE] } : { opacity: 0, x: 0 }
					}
					className="absolute inset-y-0 -right-4 -left-4"
					initial={false}
					style={{
						backgroundImage:
							"repeating-linear-gradient(-45deg, transparent 0 6px, color-mix(in oklab, currentColor 12%, transparent) 6px 8px)",
					}}
					transition={working ? { opacity: FADE, x: DRIFT } : FADE}
				/>
			)}
			<motion.span className="absolute inset-0" style={{ x: edgeX }}>
				<motion.span
					animate={{ opacity: working ? 1 : 0 }}
					className="absolute inset-y-0 right-0 w-10 bg-linear-to-r from-transparent to-white/30"
					initial={false}
					transition={FADE}
				/>
			</motion.span>
		</>
	);
}

/** The badge's check, popping in once the pill has folded. */
function DoneCheck({ reduce }: { reduce: boolean }) {
	return (
		<motion.svg
			animate={{ opacity: 1, scale: 1 }}
			aria-hidden="true"
			className="absolute size-5 text-brand-foreground"
			exit={{ opacity: 0, scale: reduce ? 1 : 0.6, transition: EXIT }}
			fill="none"
			initial={{ opacity: 0, scale: reduce ? 1 : 0.4 }}
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={2.75}
			transition={{
				opacity: { ...FADE, delay: reduce ? 0 : 0.16 },
				scale: reduce ? INSTANT : POP,
			}}
			viewBox="0 0 24 24"
		>
			<motion.path
				animate={{ pathLength: 1 }}
				d="M4.5 12.5l5 5L19.5 7"
				initial={{ pathLength: reduce ? 1 : 0 }}
				transition={reduce ? INSTANT : DRAW}
			/>
		</motion.svg>
	);
}

/**
 * A download where the whole button is the progress bar: the brand colour
 * sweeps across with drifting stripes and the label turns light where the
 * fill has passed; when done the pill folds into a round check badge, then
 * opens back into the button. A file the browser downloads itself shows
 * "Download started" with a check instead, and no percentage.
 */
export function DownloadButton({
	className,
	href,
	labels,
	onDownload,
	variant = "secondary",
	width = WIDE,
	...rest
}: DownloadButtonProps) {
	const text = { ...LABELS, ...labels };
	const reduce = Boolean(useReducedMotion());
	const [phase, setPhase] = useState<Phase>("idle");
	const [percent, setPercent] = useState<number | null>(null);
	const [finding, setFinding] = useState(false);

	// Progress drives one value; a critically damped spring smooths uneven
	// reports into a steady sweep, and the clip and the edge both read it.
	const target = useMotionValue(0);
	const smooth = useSpring(target, SPRING_GLIDE);
	const progress = reduce ? target : smooth;
	const right = useTransform(progress, (value) => `${(1 - value) * 100}%`);
	const clip = useMotionTemplate`inset(0 ${right} 0 0)`;
	const edgeX = useTransform(progress, (value) => `${(value - 1) * 100}%`);
	const fillOpacity = useMotionValue(0);
	const drainRef = useRef<AnimationPlaybackControls | null>(null);

	const report = (value: number) => {
		const clamped = Math.min(1, Math.max(0, value));
		target.set(clamped);
		setPercent(Math.round(clamped * 100));
	};

	const reset = () => {
		target.jump(0);
		smooth.jump(0);
		setPercent(null);
	};

	// Done: hold the badge, then open back into the button as the colour
	// drains, and reset the fill under it once it is gone.
	useEffect(() => {
		if (phase !== "done") {
			return;
		}
		const id = setTimeout(() => {
			setPhase("idle");
			const drain = animate(fillOpacity, 0, { duration: 0.3, ease: EASE_OUT });
			drainRef.current = drain;
			drain.then(() => {
				if (drainRef.current !== drain) {
					return;
				}
				drainRef.current = null;
				target.jump(0);
				smooth.jump(0);
				setPercent(null);
			});
		}, DONE_MS);
		return () => clearTimeout(id);
	}, [phase, fillOpacity, target, smooth]);

	useEffect(() => {
		if (phase !== "started") {
			return;
		}
		const id = setTimeout(() => setPhase("idle"), STARTED_MS);
		return () => clearTimeout(id);
	}, [phase]);

	const startHandOff = async (source: string | (() => Promise<string>)) => {
		setFinding(true);
		try {
			handOff(typeof source === "string" ? source : await source());
			setPhase("started");
		} catch {
			setPhase("idle");
		} finally {
			setFinding(false);
		}
	};

	const start = async () => {
		// A press during the drain stops it, so it cannot pull the new fill to 0.
		drainRef.current?.stop();
		drainRef.current = null;
		reset();
		if (href !== undefined) {
			await startHandOff(href);
			return;
		}
		fillOpacity.set(1);
		setPhase("working");
		try {
			await onDownload?.(report);
		} catch {
			fillOpacity.set(0);
			reset();
			setPhase("idle");
			return;
		}
		report(1);
		// The spring still trails the target: close the fill now, or the button's
		// own colour shows as a strip at the edge while the pill folds to a badge.
		smooth.jump(1);
		setPhase("done");
	};

	const done = phase === "done";
	const working = phase === "working";
	const label = labelFor(phase, text);

	return (
		<>
			<motion.button
				animate={{ width: done ? ROUND : width }}
				aria-busy={working || finding || undefined}
				aria-label={done ? text.downloaded : undefined}
				className={cn(
					"tap-h relative isolate inline-flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-full font-medium text-sm outline-none transition-colors duration-200",
					"disabled:pointer-events-none disabled:opacity-50",
					LOOK[variant],
					className
				)}
				initial={false}
				onClick={() => {
					if (phase === "idle" && !finding) {
						start();
					}
				}}
				transition={{
					scale: SPRING_PRESS,
					width: reduce ? INSTANT : SPRING_SWAP,
				}}
				type="button"
				whileTap={reduce || phase !== "idle" ? undefined : { scale: 0.96 }}
				{...rest}
			>
				<Content
					label={label}
					onFill={false}
					percent={percent}
					phase={phase}
					reduce={reduce}
				/>

				{/* The fill, clipped to the progress, with the light copy of the content on it. */}
				<motion.span
					aria-hidden="true"
					className="absolute inset-0 flex items-center justify-center overflow-hidden bg-brand text-brand-foreground"
					style={{ clipPath: clip, opacity: fillOpacity }}
				>
					<Sweep edgeX={edgeX} reduce={reduce} working={working} />
					<span className="relative">
						<Content
							label={label}
							onFill
							percent={percent}
							phase={phase}
							reduce={reduce}
						/>
					</span>
				</motion.span>

				<AnimatePresence>
					{done ? <DoneCheck key="check" reduce={reduce} /> : null}
				</AnimatePresence>

				{working && percent !== null ? (
					<span
						aria-label={text.progress}
						aria-valuemax={100}
						aria-valuemin={0}
						aria-valuenow={percent}
						className="sr-only"
						role="progressbar"
					/>
				) : null}
			</motion.button>
			<span aria-live="polite" className="sr-only">
				{done || phase === "started" ? label : ""}
			</span>
		</>
	);
}
