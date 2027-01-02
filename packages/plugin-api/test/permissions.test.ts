import { describe, expect, test } from "bun:test";
import {
	allowedAddress,
	asksNoMore,
	isPublicHost,
	NO_PERMISSIONS,
	permissionLines,
} from "../src/permissions";

const HOSTS = ["api.example.com"];

describe("hosts a plugin may ask for", () => {
	test.each(["api.example.com", "example.co", "xn--bcher-kva.example.com"])(
		"%s is fine",
		(host) => expect(isPublicHost(host)).toBe(true)
	);

	test.each([
		"",
		"localhost",
		"ipc.localhost",
		"tauri.localhost",
		"printer.local",
		"db.internal",
		"router.lan",
		"127.0.0.1",
		"10.0.0.1",
		"0x7f.1",
		"2130706433",
		"[::1]",
		"*.example.com",
		"example.com.",
		"API.example.com",
		"example.com:8080",
		"user@example.com",
		"example.com/path",
		"example",
		"-a.example.com",
	])("%p is not", (host) => expect(isPublicHost(host)).toBe(false));
});

describe("addresses a plugin may fetch", () => {
	test("an allowed host", () => {
		expect(allowedAddress("https://api.example.com/a?b=c", HOSTS).href).toBe(
			"https://api.example.com/a?b=c"
		);
		expect(allowedAddress("https://API.EXAMPLE.com/a", HOSTS).hostname).toBe(
			"api.example.com"
		);
	});

	test.each([
		"http://api.example.com/",
		"//api.example.com/",
		"/index.html",
		"data:text/plain,hi",
		"blob:https://api.example.com/1",
		"file:///etc/passwd",
		"wss://api.example.com/",
		"https://api.example.com:8443/",
		"https://user:pass@api.example.com/",
		"https://example.com/",
		"https://evil.com/?api.example.com",
		"https://api.example.com.evil.com/",
		"https://api.example.com@evil.com/",
		"https://api.example.com./",
		"https://evil.com\\@api.example.com/",
		"https://127.0.0.1/",
	])("not %s", (address) =>
		expect(() => allowedAddress(address, HOSTS)).toThrow()
	);

	test("nothing without a host in the list", () => {
		expect(() => allowedAddress("https://api.example.com/", [])).toThrow(
			"no permission to connect to api.example.com"
		);
	});

	test("a local name that got into the list is still refused", () => {
		expect(() =>
			allowedAddress("https://ipc.localhost/", ["ipc.localhost"])
		).toThrow();
		expect(() => allowedAddress("https://127.1/", ["127.0.0.1"])).toThrow();
	});
});

test("permissions in plain words", () => {
	expect(permissionLines(NO_PERMISSIONS)).toEqual([]);
	expect(
		permissionLines({ ai: true, network: HOSTS, read: true, write: true })
	).toEqual([
		"Read your pages",
		"Change your pages",
		"Connect to api.example.com",
		"Use your AI model",
	]);
});

test("an update that asks for more is noticed", () => {
	const agreed = { ...NO_PERMISSIONS, network: HOSTS, read: true };
	expect(asksNoMore(agreed, agreed)).toBe(true);
	expect(asksNoMore(NO_PERMISSIONS, agreed)).toBe(true);
	expect(asksNoMore({ ...agreed, write: true }, agreed)).toBe(false);
	expect(asksNoMore({ ...agreed, ai: true }, agreed)).toBe(false);
	expect(
		asksNoMore({ ...agreed, network: [...HOSTS, "b.example.com"] }, agreed)
	).toBe(false);
});
