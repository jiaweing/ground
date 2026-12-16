"use client";

import { cn } from "@ground/ui/lib/utils";
import { type CSSProperties, useEffect, useState } from "react";
import { useSeasonalEffects, useSeasonPreview } from "@/lib/seasonal-effects";
import { type Season, seasonOf, seasonOn } from "@/lib/seasons";

const COUNT = 30;
const HOUR = 3_600_000;
/** How far a particle drifts to either side on its way down, in pixels. */
const DRIFT = 50;

interface Particle {
	id: number;
	style: CSSProperties;
	text: string;
}

const between = (min: number, max: number): number =>
	min + Math.random() * (max - min);

const makeParticles = ({ particles, size }: Season): Particle[] =>
	Array.from({ length: COUNT }, (_, id) => {
		const seconds = between(2, 5);
		return {
			id,
			style: {
				"--season-drift": `${between(-DRIFT, DRIFT)}px`,
				// Somewhere on its way already, so they do not all start at the top.
				animationDelay: `${-between(0, seconds)}s`,
				animationDuration: `${seconds}s`,
				fontSize: between(size.min, size.max),
				left: `${between(0, 100)}%`,
				opacity: Math.random(),
			} as CSSProperties,
			text: particles[Math.floor(Math.random() * particles.length)] ?? "",
		};
	});

/** Today, also in a window that stays open past midnight. */
const useToday = (): Date => {
	const [today, setToday] = useState(() => new Date());
	useEffect(() => {
		const timer = setInterval(() => setToday(new Date()), HOUR);
		return () => clearInterval(timer);
	}, []);
	return today;
};

/**
 * The season along the top of the desktop window (docs/design/app-ui.md,
 * Desktop window). It takes no clicks, so the bar still drags and its buttons
 * still work. A preview shows over the scrim of the settings dialog.
 */
export function SeasonalBar() {
	const today = useToday();
	const preview = useSeasonPreview();
	const on = useSeasonalEffects();
	const current = on ? seasonOn(today) : null;
	const season = preview ? seasonOf(preview) : current;
	return season ? (
		<Particles key={season.id} over={preview !== null} season={season} />
	) : null;
}

function Particles({ over, season }: { over: boolean; season: Season }) {
	const [particles] = useState(() => makeParticles(season));
	return (
		<div
			aria-hidden="true"
			className={cn(
				"pointer-events-none fixed inset-x-0 top-0 h-12 select-none overflow-hidden leading-normal [mask-image:linear-gradient(to_bottom,black_60%,transparent)] motion-reduce:hidden",
				over ? "z-55" : "z-40",
				season.snow && "text-sky-600 dark:text-white"
			)}
			data-season={season.id}
			data-slot="seasonal-bar"
		>
			{particles.map(({ id, style, text }) => (
				<span className="season-particle absolute top-0" key={id} style={style}>
					{text}
				</span>
			))}
		</div>
	);
}
