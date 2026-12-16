/**
 * The seasons of the desktop title bar (docs/design/app-ui.md, Desktop window).
 * The list, the dates and the particles are Backstage's.
 */
export type SeasonId =
	| "christmas"
	| "cny"
	| "easter"
	| "halloween"
	| "new_year"
	| "st_patrick"
	| "valentine";

export interface Season {
	/** Shown in Settings; the first particle by default. */
	displayEmoji?: string;
	id: SeasonId;
	isActive: (date: Date) => boolean;
	label: string;
	/** Each particle is one of these. */
	particles: readonly string[];
	/** Particle sizes in pixels. */
	size: { max: number; min: number };
	/** A plain character, drawn as snow: white in dark, blue in light. */
	snow?: boolean;
}

const EMOJI_SIZE = { max: 18, min: 8 };

/** On a day with two seasons the first one in the list shows. */
export const SEASONS: readonly Season[] = [
	{
		id: "new_year",
		isActive: (date) => {
			const month = date.getMonth();
			const day = date.getDate();
			return (month === 11 && day === 31) || (month === 0 && day <= 2);
		},
		label: "New Year's",
		particles: ["🥳", "🍾", "🎉", "🎊", "🪅"],
		size: EMOJI_SIZE,
	},
	{
		id: "cny",
		isActive: (date) => {
			const month = date.getMonth();
			const day = date.getDate();
			// 14 February belongs to Valentine's Day.
			return (
				(month === 0 && day >= 20) || (month === 1 && day <= 18 && day !== 14)
			);
		},
		label: "Chinese New Year",
		particles: ["🧧"],
		size: EMOJI_SIZE,
	},
	{
		id: "valentine",
		isActive: (date) => date.getMonth() === 1 && date.getDate() === 14,
		label: "Valentine's Day",
		particles: ["❤️"],
		size: EMOJI_SIZE,
	},
	{
		id: "st_patrick",
		isActive: (date) => date.getMonth() === 2 && date.getDate() === 17,
		label: "St. Patrick's Day",
		particles: ["🍀"],
		size: EMOJI_SIZE,
	},
	{
		id: "easter",
		isActive: (date) => {
			const month = date.getMonth();
			const day = date.getDate();
			return (month === 2 && day >= 15) || (month === 3 && day <= 25);
		},
		label: "Easter",
		particles: ["🐰"],
		size: EMOJI_SIZE,
	},
	{
		id: "halloween",
		isActive: (date) => date.getMonth() === 9,
		label: "Halloween",
		particles: ["🎃"],
		size: EMOJI_SIZE,
	},
	{
		displayEmoji: "❄️",
		id: "christmas",
		isActive: (date) => date.getMonth() === 11,
		label: "Christmas",
		particles: ["*"],
		size: { max: 30, min: 1 },
		snow: true,
	},
];

export const seasonOn = (date: Date): Season | null =>
	SEASONS.find((season) => season.isActive(date)) ?? null;

export const seasonOf = (id: SeasonId): Season | null =>
	SEASONS.find((season) => season.id === id) ?? null;

/** "❄️ Christmas" */
export const seasonName = (season: Season): string =>
	`${season.displayEmoji ?? season.particles[0]} ${season.label}`;
