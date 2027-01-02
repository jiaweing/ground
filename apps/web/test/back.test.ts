import { expect, test } from "bun:test";
import { addLayer, closeTopLayer, watchLayers } from "@ground/ui/lib/back";

test("Back closes what is on top, one at a time", () => {
	const closed: string[] = [];
	const told: boolean[] = [];
	const stop = watchLayers((open) => told.push(open));
	const removePages = addLayer(() => closed.push("pages"));
	let menuCloses = false;
	const removeMenu = addLayer(
		() => {
			closed.push("menu");
			menuCloses = true;
		},
		() => menuCloses
	);

	expect(closeTopLayer()).toBe(true);
	// The menu still slides out, so the next one is for the pages.
	expect(closeTopLayer()).toBe(true);
	expect(closed).toEqual(["menu", "pages"]);

	removeMenu();
	expect(told).toEqual([true]);
	removePages();
	expect(told).toEqual([true, false]);
	expect(closeTopLayer()).toBe(false);
	stop();
});
