import { z } from "zod";
import type { Place } from "@/lib/places";

/**
 * Finding a place by its name, for the map view: Photon, a free search of
 * OpenStreetMap that needs no key. Only what is typed is sent, and only when
 * Search is pressed.
 */

const PHOTON = "https://photon.komoot.io/api/";
const MOST = 6;
const TIMEOUT_MS = 15_000;

const featureSchema = z.object({
	geometry: z.object({
		coordinates: z.tuple([
			z.number().min(-180).max(180),
			z.number().min(-90).max(90),
		]),
	}),
	properties: z.object({
		city: z.string().optional(),
		country: z.string().optional(),
		housenumber: z.string().optional(),
		name: z.string().optional(),
		state: z.string().optional(),
		street: z.string().optional(),
	}),
});
type Feature = z.infer<typeof featureSchema>;

export interface FoundPlace {
	/** The rest of the address, under the title. */
	detail: string;
	place: Place;
	title: string;
}

const joined = (parts: (string | undefined)[]): string =>
	[...new Set(parts.filter((part) => part))].join(", ");

const foundOf = ({ geometry, properties }: Feature): FoundPlace => {
	const [lng, lat] = geometry.coordinates;
	const { city, country, housenumber, name, state, street } = properties;
	const address = [street, housenumber].filter((part) => part).join(" ");
	const title = name || address || joined([city, state, country]);
	const area = city ?? state ?? country;
	return {
		detail: joined([name ? address : undefined, city, state, country]),
		place: { lat, lng, name: joined([title, area]) },
		title,
	};
};

/** The places a Photon answer holds; entries that make no sense are left out. */
export const placesFrom = (answer: unknown): FoundPlace[] => {
	const list = z.object({ features: z.array(z.unknown()) }).parse(answer);
	return list.features.flatMap((item) => {
		const feature = featureSchema.safeParse(item);
		return feature.success ? [foundOf(feature.data)] : [];
	});
};

/** Fails when the search does not answer. */
export const searchPlaces = async (text: string): Promise<FoundPlace[]> => {
	const url = new URL(PHOTON);
	url.searchParams.set("q", text);
	url.searchParams.set("limit", String(MOST));
	url.searchParams.set("lang", "en");
	const response = await fetch(url, {
		credentials: "omit",
		referrerPolicy: "no-referrer",
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`The place search answered ${response.status}.`);
	}
	return placesFrom(await response.json());
};
