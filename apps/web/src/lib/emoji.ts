import type { EmojiMartData } from "@emoji-mart/data";
import { search } from "@/lib/picker-rules";

/**
 * Emoji for page icons, from the emoji-mart data set. Loaded on first use,
 * so the app does not carry 430 KB of emoji names until a picker opens.
 */

export interface EmojiEntry {
	id: string;
	/** The name a screen reader reads and a tooltip shows, such as "Rocket". */
	name: string;
	/** The emoji, then its five skin tones when it has them. */
	skins: string[];
	/** Other words it is found by. */
	words: string[];
}

export interface EmojiGroup {
	emojis: EmojiEntry[];
	id: string;
	label: string;
}

export const SKIN_TONES = 6;

/** Emoji 15 is newer than many phones and Windows 10 draw, so it would show as boxes. */
const NEWEST_VERSION = 14;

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
						skins: emoji.skins.map((skin) => skin.native),
						words: emoji.keywords,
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

/** Emoji by name, then by keyword. Of equal hits the one in `recent` first wins. */
export const searchEmoji = (
	groups: EmojiGroup[],
	query: string,
	recent: readonly string[]
): EmojiEntry[] => {
	const all = groups.flatMap(({ emojis }) => emojis);
	// What is remembered is the emoji itself, in the tone it was picked in.
	const ids = new Map(
		all.flatMap(({ id, skins }) => skins.map((skin) => [skin, id] as const))
	);
	const used = new Set(recent.flatMap((emoji) => ids.get(emoji) ?? []));
	return search(
		{ all, idOf: ({ id }) => id, recent: [...used] },
		query,
		({ name, skins, words }) => ({ more: [...words, ...skins], name })
	).map(({ one }) => one);
};

/** Any emoji except flags, for "Random". */
export const randomEmoji = (groups: EmojiGroup[], tone: number): string => {
	const pool = groups
		.filter((group) => group.id !== "flags")
		.flatMap((group) => group.emojis);
	const pick = pool[Math.floor(Math.random() * pool.length)];
	return pick ? withTone(pick, tone) : "📄";
};

const TONE_KEY = "ground.emojiTone";

const readJson = <T>(key: string, fallback: T): T => {
	try {
		const raw = localStorage.getItem(key);
		return raw === null ? fallback : (JSON.parse(raw) as T);
	} catch {
		return fallback;
	}
};

export const savedTone = (): number => {
	const tone = readJson<unknown>(TONE_KEY, 0);
	return typeof tone === "number" && tone >= 0 && tone < SKIN_TONES ? tone : 0;
};

export const saveTone = (tone: number): void => {
	localStorage.setItem(TONE_KEY, JSON.stringify(tone));
};
