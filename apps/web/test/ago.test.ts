import { expect, test } from "bun:test";
import { ago, timeLeft } from "../src/lib/ago";

const NOW = Date.UTC(2027, 0, 2, 12);
const before = (ms: number) => ago(NOW - ms, NOW);

test("a past moment reads as people say it", () => {
	expect(before(-5000)).toBe("just now");
	expect(before(59_000)).toBe("just now");
	expect(before(60_000)).toBe("1 minute ago");
	expect(before(2 * 3_600_000)).toBe("2 hours ago");
	expect(before(25 * 3_600_000)).toBe("yesterday");
	expect(before(40 * 86_400_000)).toBe("on Nov 23, 2026");
});

test("time left counts down to zero", () => {
	expect(timeLeft(NOW + 581_000, NOW)).toBe("9:41");
	expect(timeLeft(NOW + 400, NOW)).toBe("0:01");
	expect(timeLeft(NOW - 1000, NOW)).toBe("0:00");
});
