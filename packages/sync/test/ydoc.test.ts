import { describe, expect, test } from "bun:test";
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector } from "yjs";
import {
	deleteSetDigest,
	historiesUnrelated,
	stateVectorCovers,
} from "../src/ydoc";

const docWith = (text: string) => {
	const doc = new Doc();
	doc.getText("t").insert(0, text);
	return doc;
};

describe("doc state", () => {
	test("delete-set digest matches whatever order updates arrive in", () => {
		const a = docWith("hello world");
		const updates: Uint8Array[] = [];
		a.on("update", (u: Uint8Array) => updates.push(u));
		a.getText("t").delete(0, 2);
		a.getText("t").delete(3, 2);
		a.getText("t").insert(1, "XY");
		a.getText("t").delete(1, 1);
		const b = new Doc();
		applyUpdate(b, encodeStateAsUpdate(a, encodeStateVector(new Doc())));
		const c = new Doc();
		const base = docWith("");
		applyUpdate(c, encodeStateAsUpdate(base));
		for (const u of [...updates].reverse()) {
			applyUpdate(c, u);
		}
		applyUpdate(c, encodeStateAsUpdate(a));
		expect(b.getText("t").toString()).toBe(a.getText("t").toString());
		expect(c.getText("t").toString()).toBe(a.getText("t").toString());
		expect(deleteSetDigest(b)).toEqual(deleteSetDigest(a));
		expect(deleteSetDigest(c)).toEqual(deleteSetDigest(a));
	});

	test("a deletion changes the digest but not the state vector", () => {
		const a = docWith("abc");
		const sv = encodeStateVector(a);
		const before = deleteSetDigest(a);
		a.getText("t").delete(0, 1);
		expect(encodeStateVector(a)).toEqual(sv);
		expect(deleteSetDigest(a)).not.toEqual(before);
	});

	test("state vector cover", () => {
		const a = docWith("abc");
		const b = new Doc();
		applyUpdate(b, encodeStateAsUpdate(a));
		expect(stateVectorCovers(encodeStateVector(b), encodeStateVector(a))).toBe(
			true
		);
		a.getText("t").insert(0, "z");
		expect(stateVectorCovers(encodeStateVector(b), encodeStateVector(a))).toBe(
			false
		);
		expect(stateVectorCovers(encodeStateVector(a), encodeStateVector(b))).toBe(
			true
		);
	});

	test("unrelated histories", () => {
		const a = docWith("same text");
		const b = docWith("same text");
		expect(historiesUnrelated(encodeStateVector(a), encodeStateVector(b))).toBe(
			true
		);
		applyUpdate(b, encodeStateAsUpdate(a));
		expect(historiesUnrelated(encodeStateVector(a), encodeStateVector(b))).toBe(
			false
		);
		expect(
			historiesUnrelated(encodeStateVector(new Doc()), encodeStateVector(a))
		).toBe(false);
	});
});
