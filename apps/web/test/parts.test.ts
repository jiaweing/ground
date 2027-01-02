import { describe, expect, test } from "bun:test";
import { inSteps, part } from "@/lib/parts";

describe("inSteps", () => {
	test("runs the steps in order, with room for other work in between", async () => {
		const done: string[] = [];
		const waiting = (name: string) => () => {
			done.push(name);
			setTimeout(() => done.push(`work after ${name}`));
		};
		await inSteps([waiting("one"), waiting("two")]);
		expect(done).toEqual(["one", "work after one", "two", "work after two"]);
	});

	test("stops at a step that fails", async () => {
		const done: string[] = [];
		const steps = inSteps([
			() => {
				throw new Error("broken");
			},
			() => done.push("next"),
		]);
		await expect(steps).rejects.toThrow("broken");
		expect(done).toEqual([]);
	});
});

describe("part", () => {
	test("is fetched once and then there at once", async () => {
		let fetched = 0;
		const number = part(() => {
			fetched += 1;
			return Promise.resolve(7);
		});
		expect(number.now()).toBeNull();
		expect(await Promise.all([number.load(), number.load()])).toEqual([7, 7]);
		expect(number.now()).toBe(7);
		expect(fetched).toBe(1);
	});

	test("is tried again after it did not come", async () => {
		const answers = [
			Promise.reject(new Error("offline")),
			Promise.resolve("page"),
		];
		const page = part(() => answers.shift() ?? Promise.reject());
		await expect(page.load()).rejects.toThrow("offline");
		expect(page.now()).toBeNull();
		expect(await page.load()).toBe("page");
	});
});
