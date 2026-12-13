import type { EmojiMartData } from "@emoji-mart/data";

/**
 * Emoji for page icons, from the emoji-mart data set. Loaded on first use,
 * so the app does not carry 430 KB of emoji names until a picker opens.
 */

export interface EmojiEntry {
	id: string;
	/** The name a screen reader reads and a tooltip shows, such as "Rocket". */
	name: string;
	/** Lower-case name and keywords, for search. */
	search: string;
	/** The emoji, then its five skin tones when it has them. */
	skins: string[];
}

export interface EmojiGroup {
	emojis: EmojiEntry[];
	id: string;
	label: string;
}

export const SKIN_TONES = 6;

/** Emoji 15 is newer than many phones and Windows 10 draw, so it would show as boxes. */
const NEWEST_VERSION = 14;

const SPACES = /\s+/;

const LABELS: Record<string, string> = {
	activity: "Activities",
	flags: "Flags",
	foods: "Food and drink",
	nature: "Animals and nature",
	objects: "Objects",
	people: "Smileys and people",
	places: "Travel and places",
	symbols: "Symbols",
};

let loading: Promise<EmojiGroup[]> | null = null;

export const loadEmoji = (): Promise<EmojiGroup[]> => {
	loading ??= import("@emoji-mart/data/sets/15/native.json").then((module) => {
		const data = module.default as unknown as EmojiMartData;
		return data.categories.map((category) => ({
			emojis: category.emojis.flatMap((id) => {
				const emoji = data.emojis[id];
				if (!emoji || emoji.version > NEWEST_VERSION) {
					return [];
				}
				return [
					{
						id,
						name: emoji.name,
						search: [emoji.name, ...emoji.keywords].join(" ").toLowerCase(),
						skins: emoji.skins.map((skin) => skin.native),
					},
				];
			}),
			id: category.id,
			label: LABELS[category.id] ?? category.id,
		}));
	});
	loading.catch(() => {
		loading = null;
	});
	return loading;
};

/** The emoji in the chosen skin tone (0 is the default yellow). */
export const withTone = (emoji: EmojiEntry, tone: number): string =>
	emoji.skins[tone] ?? emoji.skins[0] ?? "";

/** Emoji whose name or keywords start with every word typed, names first. */
export const searchEmoji = (
	groups: EmojiGroup[],
	query: string
): EmojiEntry[] => {
	const words = query.toLowerCase().split(SPACES).filter(Boolean);
	if (words.length === 0) {
		return [];
	}
	const found: EmojiEntry[] = [];
	for (const group of groups) {
		for (const emoji of group.emojis) {
			const terms = emoji.search.split(" ");
			if (words.every((word) => terms.some((term) => term.startsWith(word)))) {
				found.push(emoji);
			}
		}
	}
	return found;
};

/** Any emoji except flags, for "Random". */
export const randomEmoji = (groups: EmojiGroup[], tone: number): string => {
	const pool = groups
		.filter((group) => group.id !== "flags")
		.flatMap((group) => group.emojis);
	const pick = pool[Math.floor(Math.random() * pool.length)];
	return pick ? withTone(pick, tone) : "📄";
};

const RECENT_KEY = "ground.recentEmoji";
const TONE_KEY = "ground.emojiTone";
const RECENT_COUNT = 18;

const readJson = <T>(key: string, fallback: T): T => {
	try {
		const raw = localStorage.getItem(key);
		return raw === null ? fallback : (JSON.parse(raw) as T);
	} catch {
		return fallback;
	}
};

export const recentEmoji = (): string[] => {
	const list = readJson<unknown>(RECENT_KEY, []);
	return Array.isArray(list)
		? list.filter((item): item is string => typeof item === "string")
		: [];
};

export const rememberEmoji = (emoji: string): void => {
	const next = [emoji, ...recentEmoji().filter((item) => item !== emoji)];
	localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, RECENT_COUNT)));
};

export const savedTone = (): number => {
	const tone = readJson<unknown>(TONE_KEY, 0);
	return typeof tone === "number" && tone >= 0 && tone < SKIN_TONES ? tone : 0;
};

export const saveTone = (tone: number): void => {
	localStorage.setItem(TONE_KEY, JSON.stringify(tone));
};
