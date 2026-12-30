import { describe, expect, test } from "bun:test";
import { captionOf, pageImages } from "../src/lib/page-images";

const image = (url: string) => ({
	children: [{ text: "" }],
	type: "img",
	url,
});

describe("the pictures of a page", () => {
	test("are in reading order, also inside other blocks", () => {
		const first = image("a.png");
		const second = image("b.png");
		const third = image("c.png");
		const nodes = [
			first,
			{ children: [{ text: "words" }], type: "p" },
			{ children: [{ children: [second], type: "p" }], type: "blockquote" },
			third,
		];
		expect(pageImages(nodes)).toEqual([first, second, third]);
	});

	test("leave out a picture without an address", () => {
		expect(pageImages([{ children: [{ text: "" }], type: "img" }])).toEqual([]);
	});

	test("have their caption as plain text", () => {
		const caption = [{ text: "First " }, { bold: true, text: "evening" }];
		expect(captionOf({ ...image("a.png"), caption })).toBe("First evening");
		expect(captionOf(image("a.png"))).toBe("");
	});
});
