import { describe, expect, test } from "bun:test";
import { placesFrom } from "../src/lib/place-search";
import {
	boundsOf,
	groupPlaces,
	placeName,
	placeOf,
	placeText,
} from "../src/lib/places";

const TOWER = { lat: 48.858_26, lng: 2.2945, name: "Eiffel Tower, Paris" };

describe("place values", () => {
	test("a place reads back as it was written", () => {
		expect(placeText(TOWER)).toBe("Eiffel Tower, Paris (48.85826, 2.2945)");
		expect(placeOf(placeText(TOWER))).toEqual(TOWER);
		const bare = { lat: -33.8568, lng: 151.2153, name: "" };
		expect(placeText(bare)).toBe("-33.8568, 151.2153");
		expect(placeOf(placeText(bare))).toEqual(bare);
	});

	test("brackets in a name stay in the name", () => {
		const named = { lat: 1.5, lng: -2, name: "Bath (Somerset)" };
		expect(placeOf(placeText(named))).toEqual(named);
	});

	test("a list of two numbers is a place too", () => {
		expect(placeOf(["48.1", "11.5"])).toEqual({
			lat: 48.1,
			lng: 11.5,
			name: "",
		});
	});

	test("other text is not a place and shows as it is", () => {
		for (const value of [null, true, 48, "Paris", "91, 0", "Far (0, 181)"]) {
			expect(placeOf(value)).toBeNull();
		}
		expect(placeName("Paris")).toBe("Paris");
		expect(placeName(null)).toBe("");
		expect(placeName("48.85826, 2.2945")).toBe("48.85826, 2.2945");
		expect(placeName(placeText(TOWER))).toBe(TOWER.name);
	});
});

describe("groupPlaces", () => {
	const at = (name: string, lat: number, lng: number) => ({
		place: { lat, lng, name },
	});
	const ITEMS = [
		at("Paris", 48.86, 2.35),
		at("Versailles", 48.8, 2.12),
		at("Sydney", -33.87, 151.21),
	];
	const names = (zoom: number) =>
		groupPlaces(ITEMS, zoom).map((group) =>
			group.items.map((item) => item.place.name)
		);

	test("close places are one marker until the map is near enough", () => {
		expect(names(2)).toEqual([["Paris", "Versailles"], ["Sydney"]]);
		expect(names(12)).toEqual([["Paris"], ["Versailles"], ["Sydney"]]);
	});

	test("the corners hold every place", () => {
		expect(boundsOf(ITEMS.map((item) => item.place))).toEqual([
			2.12, -33.87, 151.21, 48.86,
		]);
		expect(boundsOf([])).toBeNull();
	});
});

describe("placesFrom", () => {
	const feature = (coordinates: number[], properties: object) => ({
		geometry: { coordinates, type: "Point" },
		properties,
		type: "Feature",
	});

	test("longitude comes first in the answer", () => {
		const found = placesFrom({
			features: [
				feature([2.2945, 48.858_26], {
					city: "Paris",
					country: "France",
					housenumber: "5",
					name: "Eiffel Tower",
					street: "Avenue Anatole France",
				}),
			],
		});
		expect(found).toEqual([
			{
				detail: "Avenue Anatole France 5, Paris, France",
				place: TOWER,
				title: "Eiffel Tower",
			},
		]);
	});

	test("a city is not named twice, and entries without a point are left out", () => {
		const found = placesFrom({
			features: [
				feature([13.4, 52.5], { city: "Berlin", name: "Berlin" }),
				feature([500, 0], { name: "Nowhere" }),
				{ properties: {} },
			],
		});
		expect(found.map((item) => item.place.name)).toEqual(["Berlin"]);
	});

	test("an answer of another shape fails", () => {
		expect(() => placesFrom({ message: "busy" })).toThrow();
	});
});
