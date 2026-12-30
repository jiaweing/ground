import type { PropertyDef, PropertyValue } from "@ground/core/model/database";

/**
 * The value of a place property (docs/format.md, Databases): text with the
 * coordinates in brackets at its end, "Eiffel Tower, Paris (48.85826, 2.2945)",
 * so the note reads well anywhere. Plain "48.85826, 2.2945" and a list of the
 * two numbers, as Obsidian's map plugins write them, are read too.
 */
export interface Place {
	lat: number;
	lng: number;
	/** Empty when the value holds only coordinates. */
	name: string;
}

const NUMBER = "([+-]?\\d{1,3}(?:\\.\\d+)?)";
const PAIR = new RegExp(`^\\s*${NUMBER}\\s*,\\s*${NUMBER}\\s*$`);
const NAMED = new RegExp(
	`^(.*?)\\s*\\(\\s*${NUMBER}\\s*,\\s*${NUMBER}\\s*\\)$`
);

/** About a metre, so a file does not carry digits that mean nothing. */
const DIGITS = 5;

const placeAt = (name: string, lat: number, lng: number): Place | null =>
	Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng, name } : null;

/** A value as a place, or null when it has no coordinates. */
export const placeOf = (value: PropertyValue): Place | null => {
	const text = Array.isArray(value) ? value.join(",") : value;
	if (typeof text !== "string") {
		return null;
	}
	const pair = PAIR.exec(text);
	if (pair) {
		return placeAt("", Number(pair[1]), Number(pair[2]));
	}
	const named = NAMED.exec(text.trim());
	return named
		? placeAt(named[1] ?? "", Number(named[2]), Number(named[3]))
		: null;
};

const degrees = (value: number): string =>
	String(Number(value.toFixed(DIGITS)));

/** A place as its property value. */
export const placeText = ({ lat, lng, name }: Place): string => {
	const at = `${degrees(lat)}, ${degrees(lng)}`;
	return name ? `${name} (${at})` : at;
};

/** A place's name; its coordinates when it has none; other text as it is. */
export const placeName = (value: PropertyValue): string => {
	const place = placeOf(value);
	if (!place) {
		return Array.isArray(value) ? value.join(", ") : String(value ?? "");
	}
	return place.name || `${degrees(place.lat)}, ${degrees(place.lng)}`;
};

/** The property a map reads: the view's own, else the first place. */
export const placePropertyOf = (
	properties: readonly PropertyDef[],
	id: string | null
): PropertyDef | null => {
	const places = properties.filter((property) => property.type === "place");
	return places.find((property) => property.id === id) ?? places[0] ?? null;
};

/** The size of the whole world on a map tile, in px, at zoom 0. */
const WORLD = 512;

/** Where a place is on the flat world map, from 0 to 1 each way. */
const onMap = ({ lat, lng }: Place): [number, number] => {
	const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
	return [
		lng / 360 + 0.5,
		0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
	];
};

export interface PlaceGroup<T> {
	items: T[];
	lat: number;
	lng: number;
}

/**
 * Items whose markers would overlap at this zoom, as one group each. A group
 * sits on its first item, so it stays put while others join it.
 */
export const groupPlaces = <T extends { place: Place }>(
	items: readonly T[],
	zoom: number,
	reach = 40
): PlaceGroup<T>[] => {
	const size = WORLD * 2 ** zoom;
	const cells = new Map<
		string,
		{ at: [number, number]; group: PlaceGroup<T> }
	>();
	const groups: PlaceGroup<T>[] = [];
	for (const item of items) {
		const [x, y] = onMap(item.place).map((part) => part * size) as [
			number,
			number,
		];
		const column = Math.floor(x / reach);
		const row = Math.floor(y / reach);
		const near = [-1, 0, 1]
			.flatMap((dx) =>
				[-1, 0, 1].map((dy) => cells.get(`${column + dx}:${row + dy}`))
			)
			.find(
				(cell) => cell && Math.hypot(cell.at[0] - x, cell.at[1] - y) < reach
			);
		if (near) {
			near.group.items.push(item);
			continue;
		}
		const group = { items: [item], lat: item.place.lat, lng: item.place.lng };
		groups.push(group);
		cells.set(`${column}:${row}`, { at: [x, y], group });
	}
	return groups;
};

/** The corners that hold every place, as [west, south, east, north]. */
export const boundsOf = (
	places: readonly Place[]
): [number, number, number, number] | null => {
	if (places.length === 0) {
		return null;
	}
	const lats = places.map((place) => place.lat);
	const lngs = places.map((place) => place.lng);
	return [
		Math.min(...lngs),
		Math.min(...lats),
		Math.max(...lngs),
		Math.max(...lats),
	];
};
