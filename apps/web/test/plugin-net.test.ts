import { afterEach, describe, expect, test } from "bun:test";
import { fetchForPlugin } from "../src/lib/plugins/net";

const realFetch = globalThis.fetch;
const HOSTS = ["api.example.com"];
const running = new AbortController().signal;

/** Answers every request and notes it, in place of the network. */
const answer = (make: () => Response) => {
	const asked: { init: RequestInit; url: string }[] = [];
	globalThis.fetch = ((url: URL, init: RequestInit) => {
		asked.push({ init, url: url.href });
		return Promise.resolve(make());
	}) as unknown as typeof fetch;
	return asked;
};

afterEach(() => {
	globalThis.fetch = realFetch;
});

describe("nothing is sent to", () => {
	test.each([
		"https://evil.example/",
		"https://api.example.com.evil.example/",
		"https://evil.example/?https://api.example.com/",
		"https://api.example.com@evil.example/",
		"https://user:word@api.example.com/",
		"https://api.example.com:8443/",
		"https://sub.api.example.com/",
		"https://api.example.com./",
		"http://api.example.com/",
		"//api.example.com/",
		"/pages",
		"file:///etc/hosts",
		"blob:https://api.example.com/1",
		"data:text/plain,hi",
		"https://127.0.0.1/",
		"https://localhost/",
		"https://ipc.localhost/",
	])("%s", async (address) => {
		const asked = answer(() => new Response("secret"));
		await expect(fetchForPlugin({ address }, HOSTS, running)).rejects.toThrow();
		expect(asked).toEqual([]);
	});

	test("any host without the permission", async () => {
		const asked = answer(() => new Response("secret"));
		await expect(
			fetchForPlugin({ address: "https://api.example.com/" }, [], running)
		).rejects.toThrow("no permission to connect to api.example.com");
		expect(asked).toEqual([]);
	});

	// A manifest with one is refused already; this is the second lock.
	test("this computer, also when it is on the list", async () => {
		const asked = answer(() => new Response("secret"));
		await expect(
			fetchForPlugin(
				{ address: "https://ipc.localhost/" },
				["ipc.localhost"],
				running
			)
		).rejects.toThrow();
		expect(asked).toEqual([]);
	});
});

test("an allowed host gets no cookies, no address of the app and no redirect", async () => {
	const asked = answer(() => new Response("hello", { status: 201 }));
	const reply = await fetchForPlugin(
		{ address: "https://API.example.com/a", body: "{}", method: "POST" },
		HOSTS,
		running
	);
	expect(reply).toMatchObject({ ok: true, status: 201, text: "hello" });
	expect(asked).toHaveLength(1);
	expect(asked[0]?.url).toBe("https://api.example.com/a");
	expect(asked[0]?.init).toMatchObject({
		body: "{}",
		credentials: "omit",
		method: "POST",
		redirect: "error",
		referrerPolicy: "no-referrer",
	});
});

test("a reply that does not end is cut off", async () => {
	const block = new Uint8Array(1024 * 1024);
	let sent = 0;
	answer(
		() =>
			new Response(
				new ReadableStream({
					pull: (controller) => {
						sent += 1;
						controller.enqueue(block);
					},
				})
			)
	);
	await expect(
		fetchForPlugin({ address: "https://api.example.com/" }, HOSTS, running)
	).rejects.toThrow("larger than 10 MB");
	expect(sent).toBeLessThan(20);
});
