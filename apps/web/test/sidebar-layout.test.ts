import { describe, expect, test } from "bun:test";
import {
	asideClass,
	askPanelClass,
	pageColumnClass,
} from "../src/lib/sidebar-layout";

/** What makes a card: its surface, corners, shadow and the gap above and below. */
const CARD = /^(bg-|md:(overflow|rounded|shadow|my)-)/;
const card = (classes: string): string[] =>
	classes
		.split(" ")
		.filter((name) => CARD.test(name))
		.sort();

describe("askPanelClass", () => {
	test("Standard is flush, on the same surface as the sidebar", () => {
		expect(card(askPanelClass("standard"))).toEqual(["bg-background"]);
		expect(card(asideClass("standard", false, false))).toEqual([
			"bg-background",
		]);
	});

	test("Inset is the same card as the page column", () => {
		expect(card(askPanelClass("inset"))).toEqual(
			card(pageColumnClass("inset", false))
		);
	});

	test("Floating is the same card as the sidebar, on the right", () => {
		expect(card(askPanelClass("floating"))).toEqual(
			card(asideClass("floating", false, false))
		);
		expect(askPanelClass("floating").split(" ")).toContain("md:mr-2");
	});
});
