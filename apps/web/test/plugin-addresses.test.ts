import { expect, test } from "bun:test";
import { addedHosts } from "../src/lib/plugins/addresses";

const BEFORE =
	"See ![](https://img.example/a.png) and https://old.example/x too";

test.each([
	"![](https://evil.example/?t=secret)",
	"![](HTTPS://EVIL.example/?t=secret)",
	"![](http://evil.example/?t=secret)",
	"![](//evil.example/?t=secret)",
	"![](\\\\evil.example/a)",
	"![](https:/\\evil.example/a)",
	"![](https:evil.example/a)",
	"<img src='https://evil.example/a'>",
	'<img src="//evil.example/a">',
	"<img src=//evil.example/a>",
	"![](https&colon;//evil.example/a)",
	"![](https&#58;//evil.example/a)",
	"![](https&#x3a;//evil.example/a)",
	"![](&#104;ttps://evil.example/a)",
	"![](https&#0000000058;//evil.example/a)",
	"![](%68ttps://evil.example/a)",
	"![](https%3A//evil.example/a)",
	"![](&percnt;68ttps://evil.example/a)",
	"![][a]\n\n[a]: https://evil.example/a",
	"![][a]\n\n[a]://evil.example/a",
	"[link](https://evil.example)",
	"<https://evil.example/a>",
])("%p needs the permission for its host", (text) => {
	expect(addedHosts(BEFORE, `${BEFORE}\n${text}`, [])).toEqual([
		"evil.example",
	]);
});

test("an address cannot hide behind a line break", () => {
	expect(
		addedHosts("", '<img src="ht\ntps://evil.example/a">', [])
	).not.toEqual([]);
	expect(addedHosts("", "![](h&Tab;ttps://evil.example/a)", [])).not.toEqual(
		[]
	);
});

test("what the page had can stay, move and go", () => {
	expect(addedHosts(BEFORE, `New title\n\n${BEFORE}`, [])).toEqual([]);
	expect(addedHosts(BEFORE, "https://old.example/x", [])).toEqual([]);
	expect(addedHosts(BEFORE, "", [])).toEqual([]);
});

test("a host the page had does not open the whole host", () => {
	expect(
		addedHosts(BEFORE, "![](https://img.example/a.png?t=secret)", [])
	).toEqual(["img.example"]);
});

test.each([
	"![](https://img.example/a.png'secret)",
	"![](https://old.example'@evil.example/?t=secret)",
	"![](https://old.example*@evil.example/?t=secret)",
	"![](https://old.example&#32;@evil.example/?t=secret)",
	"![](https://'@evil.example/?t=secret)",
	"![](<https://old.example @evil.example/?t=secret>)",
	"![](<https://old.example] @evil.example/?t=secret>)",
	"![](<https://old.example\\> @evil.example/?t=secret>)",
	"![](<https:\t//evil.example/?t=secret>)",
	"![[https://old.example @evil.example/?t=secret.png]]",
])("%p is not an address the page had", (text) => {
	const before = `${BEFORE}\nhttps://old.example`;
	expect(addedHosts(before, `${before}\n${text}`, [])).not.toEqual([]);
	expect(addedHosts(before, `${before}\n${text}`, ["old.example"])).not.toEqual(
		[]
	);
});

test("an address the page had can become a link", () => {
	const url = "https://old.example/x";
	for (const text of [`[${url}](${url})`, `<${url}>`]) {
		expect(addedHosts(BEFORE, text, [])).toEqual([]);
	}
});

test("a long page of half addresses is read in time", () => {
	const text = "<  https:'//[[ =".repeat(50_000);
	const start = performance.now();
	addedHosts("", text, []);
	expect(performance.now() - start).toBeLessThan(5000);
});

test("an allowed host can be added, over https only", () => {
	expect(
		addedHosts("", "![](https://good.example/a.png)", ["good.example"])
	).toEqual([]);
	expect(
		addedHosts("", "![](http://good.example/a.png)", ["good.example"])
	).toEqual(["good.example"]);
	expect(
		addedHosts("", "![](https://good.example.evil.example/)", ["good.example"])
	).toEqual(["good.example.evil.example"]);
});

test.each([
	"Plain text with a colon: and a / slash",
	"- [ ] Buy milk // or not",
	"`a // b` and 1//2",
	"![](Attachments/photo.png)",
	"[[Another page]]",
	"Call at 10:30, see [notes](Projects/Notes.md)",
])("%p has no web address", (text) => {
	expect(addedHosts("", text, [])).toEqual([]);
});
