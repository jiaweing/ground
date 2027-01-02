import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rename, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { inspect as bunInspect } from "bun";
import { defaultKeyDir, userDataDir } from "../src/app-dir";
import {
	DeviceKey,
	forgetIdentity,
	KeyMissingError,
	type KeyVault,
	keyFilePath,
	loadIdentity,
} from "../src/identity";
import { memoryVault } from "./harness";

const OWNER_ONLY = 0o600;
const MODE_BITS = 0o1000;

let dirs: string[] = [];

const tempDir = async (): Promise<string> => {
	const dir = await mkdtemp(join(tmpdir(), "ground-sync-identity-"));
	dirs.push(dir);
	return dir;
};

afterEach(async () => {
	await Promise.all(
		dirs.map((dir) => rm(dir, { force: true, recursive: true }))
	);
	dirs = [];
});

const exists = (path: string): Promise<boolean> =>
	stat(path).then(
		() => true,
		() => false
	);

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/** A machine without a keychain: every call fails, as `Bun.secrets` does there. */
const noKeychain: KeyVault = {
	get: () => Promise.reject(new Error("No keychain")),
	set: () => Promise.reject(new Error("No keychain")),
};

describe("device identity", () => {
	test("the key goes in the keychain, never on disk, and loads back the same", async () => {
		const dir = await tempDir();
		const vault = memoryVault();
		const first = await loadIdentity(dir, vault, await tempDir());
		expect(first.state.keyStore).toBe("keychain");
		expect(await exists(join(dir, "identity.key"))).toBe(false);
		const stored = await vault.get(`device-key:${first.state.workspaceSyncId}`);
		expect(stored).toBe(base64(first.key.bytes()));
		const state = await readFile(join(dir, "state.json"), "utf8");
		expect(state).not.toContain(stored ?? "");
		const again = await loadIdentity(dir, vault);
		expect(again.key.bytes()).toEqual(first.key.bytes());
		expect(again.state).toEqual(first.state);
	});

	test("without a keychain the key is a file outside the workspace only its owner can read", async () => {
		const dir = await tempDir();
		const keyDir = await tempDir();
		const first = await loadIdentity(dir, noKeychain, keyDir);
		expect(first.state.keyStore).toBe("file");
		const keyPath = keyFilePath(keyDir, first.state);
		expect(keyPath.startsWith(keyDir)).toBe(true);
		expect(await readFile(keyPath, "utf8")).toBe(base64(first.key.bytes()));
		expect(await exists(join(dir, "identity.key"))).toBe(false);
		// Windows has no POSIX modes; there the folder's ACL applies instead.
		if (process.platform !== "win32") {
			expect((await stat(keyPath)).mode % MODE_BITS).toBe(OWNER_ONLY);
		}
		const again = await loadIdentity(dir, noKeychain, keyDir);
		expect(again.key.bytes()).toEqual(first.key.bytes());
	});

	test("a key an older version left in the workspace moves out on load", async () => {
		const dir = await tempDir();
		const oldKeyDir = await tempDir();
		const first = await loadIdentity(dir, noKeychain, oldKeyDir);
		const legacyPath = join(dir, "identity.key");
		await rename(keyFilePath(oldKeyDir, first.state), legacyPath);

		const keyDir = await tempDir();
		const again = await loadIdentity(dir, noKeychain, keyDir);
		expect(again.key.bytes()).toEqual(first.key.bytes());
		expect(again.state).toEqual(first.state);
		expect(await exists(legacyPath)).toBe(false);
		expect(await readFile(keyFilePath(keyDir, first.state), "utf8")).toBe(
			base64(first.key.bytes())
		);
		const third = await loadIdentity(dir, noKeychain, keyDir);
		expect(third.key.bytes()).toEqual(first.key.bytes());
	});

	test("a file key missing from both places is an error, not a new identity", async () => {
		const dir = await tempDir();
		await loadIdentity(dir, noKeychain, await tempDir());
		const state = await readFile(join(dir, "state.json"), "utf8");
		await expect(
			loadIdentity(dir, noKeychain, await tempDir())
		).rejects.toThrow("missing from the app data folder");
		expect(await readFile(join(dir, "state.json"), "utf8")).toBe(state);
	});

	test("the sync folder gets a .gitignore that ignores everything in it", async () => {
		const dir = join(await tempDir(), ".ground", "sync");
		await loadIdentity(dir, memoryVault(), await tempDir());
		expect(await readFile(join(dir, ".gitignore"), "utf8")).toBe("*\n");
	});

	test("a key kept in the keychain is never silently replaced", async () => {
		const dir = await tempDir();
		await loadIdentity(dir, memoryVault());
		const state = await readFile(join(dir, "state.json"), "utf8");
		await expect(loadIdentity(dir, memoryVault())).rejects.toThrow(
			"missing from the OS keychain"
		);
		expect(await readFile(join(dir, "state.json"), "utf8")).toBe(state);
		expect(await exists(join(dir, "identity.key"))).toBe(false);
	});

	test("a copy of the folder can start over as a new device", async () => {
		const dir = await tempDir();
		const first = await loadIdentity(dir, memoryVault());
		const vault = memoryVault();
		await expect(loadIdentity(dir, vault)).rejects.toBeInstanceOf(
			KeyMissingError
		);
		await forgetIdentity(dir);
		const second = await loadIdentity(dir, vault);
		expect(second.state.workspaceSyncId).not.toBe(first.state.workspaceSyncId);
		expect(second.key.bytes()).not.toEqual(first.key.bytes());
	});

	test("printing a key or an identity never shows the key", async () => {
		const identity = await loadIdentity(await tempDir(), memoryVault());
		const bytes = identity.key.bytes();
		const secrets = [base64(bytes), Buffer.from(bytes).toString("hex")];
		const shown = [
			String(identity.key),
			`${identity.key}`,
			JSON.stringify(identity),
			inspect(identity),
			bunInspect(identity),
			inspect(new DeviceKey(bytes)),
		];
		for (const text of shown) {
			expect(text).toContain("[device key redacted]");
			for (const secret of secrets) {
				expect(text).not.toContain(secret);
			}
		}
	});
});

describe("app data folder", () => {
	const home = "/home/jo";
	const winHome = String.raw`C:\Users\jo`;
	const roaming = String.raw`C:\Users\jo\AppData\Roaming`;

	test("follows each OS's convention", () => {
		expect(
			userDataDir({
				env: { APPDATA: String.raw`D:\Profiles\jo\Roaming` },
				home: winHome,
				platform: "win32",
			})
		).toBe(String.raw`D:\Profiles\jo\Roaming`);
		expect(userDataDir({ env: {}, home: winHome, platform: "win32" })).toBe(
			roaming
		);
		expect(
			userDataDir({ env: {}, home: "/Users/jo", platform: "darwin" })
		).toBe("/Users/jo/Library/Application Support");
		expect(
			userDataDir({ env: { XDG_DATA_HOME: "/data" }, home, platform: "linux" })
		).toBe("/data");
		expect(userDataDir({ env: {}, home, platform: "linux" })).toBe(
			"/home/jo/.local/share"
		);
	});

	test("ignores a variable that is not an absolute path", () => {
		expect(
			userDataDir({ env: { XDG_DATA_HOME: "data" }, home, platform: "linux" })
		).toBe("/home/jo/.local/share");
		expect(
			userDataDir({
				env: { APPDATA: "AppData" },
				home: winHome,
				platform: "win32",
			})
		).toBe(roaming);
	});

	test("keys go in the app's own folder", () => {
		expect(defaultKeyDir({ env: {}, home, platform: "linux" })).toBe(
			"/home/jo/.local/share/ai.amajor.ground/sync-keys"
		);
	});
});
