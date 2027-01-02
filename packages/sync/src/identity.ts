import { randomBytes, randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { secrets } from "bun";
import { z } from "zod";
import { defaultKeyDir } from "./app-dir";
import { KEYCHAIN_SERVICE } from "./constants";
import { prepareSyncDir, readJson, writeJson, writePrivateFile } from "./files";
import { deviceNameSchema } from "./schemas";

const SECRET_KEY_BYTES = 32;
const REDACTED = "[device key redacted]";

const stateSchema = z.object({
	deviceName: deviceNameSchema,
	keyStore: z.enum(["keychain", "file"]),
	version: z.literal(1),
	/** Names this workspace's key in the keychain. */
	workspaceSyncId: z.uuid(),
});
export type SyncState = z.infer<typeof stateSchema>;

/** Where the device key lives. The OS keychain (`Bun.secrets`) by default; tests pass their own. */
export interface KeyVault {
	get: (name: string) => Promise<string | null>;
	set: (name: string, value: string) => Promise<void>;
}

export const osKeychain: KeyVault = {
	get: (name) => secrets.get({ name, service: KEYCHAIN_SERVICE }),
	set: (name, value) => secrets.set({ name, service: KEYCHAIN_SERVICE, value }),
};

/**
 * The device's secret key. The bytes sit in a private field and every way of printing the object
 * (string, JSON, `console.log`, `Bun.inspect`) shows a placeholder, so a log line or an error
 * report that includes it by accident cannot leak it.
 */
export class DeviceKey {
	readonly #bytes: Uint8Array;

	constructor(bytes: Uint8Array) {
		if (bytes.length !== SECRET_KEY_BYTES) {
			throw new Error("A device key is 32 bytes");
		}
		this.#bytes = Uint8Array.from(bytes);
	}

	/** A copy of the key, for the transport only. */
	bytes(): Uint8Array {
		return Uint8Array.from(this.#bytes);
	}

	toString(): string {
		return REDACTED;
	}

	toJSON(): string {
		return REDACTED;
	}

	[Symbol.for("nodejs.util.inspect.custom")](): string {
		return REDACTED;
	}
}

/** The workspace folder is not where its key is, as after copying it to another computer. */
export class KeyMissingError extends Error {}

export interface Identity {
	key: DeviceKey;
	state: SyncState;
}

const keyName = (state: Pick<SyncState, "workspaceSyncId">) =>
	`device-key:${state.workspaceSyncId}`;

const decodeKey = (encoded: string): DeviceKey => {
	const bytes = Buffer.from(encoded.trim(), "base64");
	if (bytes.length !== SECRET_KEY_BYTES) {
		throw new Error("The stored sync key is damaged");
	}
	return new DeviceKey(bytes);
};

/** False without a keychain, and with one that is locked or does not keep the key. */
const keptInKeychain = async (
	vault: KeyVault,
	name: string,
	encoded: string
): Promise<boolean> => {
	try {
		await vault.set(name, encoded);
		return (await vault.get(name)) === encoded;
	} catch {
		return false;
	}
};

const readKeyFile = async (path: string): Promise<string | null> => {
	try {
		return await readFile(path, "utf8");
	} catch {
		return null;
	}
};

/** Where the key of a workspace without a keychain lives, outside the workspace. */
export const keyFilePath = (
	keyDir: string,
	state: Pick<SyncState, "workspaceSyncId">
): string => join(keyDir, `${state.workspaceSyncId}.key`);

/** Where older versions kept that key: inside the workspace, where it travelled with it. */
const legacyKeyPath = (syncDir: string) => join(syncDir, "identity.key");

/**
 * The key from its file, moving it out of the workspace first when an older version left it
 * there. The old file goes only once the new one is written.
 */
const readStoredKeyFile = async (
	syncDir: string,
	keyDir: string,
	state: SyncState
): Promise<string | null> => {
	const path = keyFilePath(keyDir, state);
	const current = await readKeyFile(path);
	if (current) {
		return current;
	}
	const legacyPath = legacyKeyPath(syncDir);
	const legacy = await readKeyFile(legacyPath);
	if (!legacy) {
		return null;
	}
	decodeKey(legacy);
	await writePrivateFile(path, legacy.trim());
	await rm(legacyPath, { force: true });
	return legacy;
};

/**
 * Loads this device's key for the workspace, creating it on first use. The key goes in the OS
 * keychain when there is one, otherwise in a file readable by the owner only in `keyDir`, the
 * app's data folder outside the workspace. A key once stored in the keychain is never silently
 * replaced: when the keychain stops answering that is an error, not a new identity.
 */
export async function loadIdentity(
	syncDir: string,
	vault: KeyVault = osKeychain,
	keyDir: string = defaultKeyDir()
): Promise<Identity> {
	await prepareSyncDir(syncDir);
	const statePath = join(syncDir, "state.json");
	const existing = await readJson(statePath, stateSchema);
	if (existing) {
		const encoded =
			existing.keyStore === "keychain"
				? await vault.get(keyName(existing))
				: await readStoredKeyFile(syncDir, keyDir, existing);
		if (!encoded) {
			throw new KeyMissingError(
				`The sync key is missing from the ${existing.keyStore === "keychain" ? "OS keychain" : "app data folder"}. Remove this device on the other one and pair again.`
			);
		}
		return { key: decodeKey(encoded), state: existing };
	}
	const workspaceSyncId = randomUUID();
	const bytes = new Uint8Array(randomBytes(SECRET_KEY_BYTES));
	const encoded = Buffer.from(bytes).toString("base64");
	const useKeychain = await keptInKeychain(
		vault,
		keyName({ workspaceSyncId }),
		encoded
	);
	const state: SyncState = {
		deviceName: deviceNameSchema.catch("Ground device").parse(hostname()),
		keyStore: useKeychain ? "keychain" : "file",
		version: 1,
		workspaceSyncId,
	};
	if (!useKeychain) {
		await writePrivateFile(keyFilePath(keyDir, state), encoded);
	}
	// Without its state an old in-workspace key belongs to no identity; it must not travel on.
	await rm(legacyKeyPath(syncDir), { force: true });
	await writeJson(statePath, state);
	const key = new DeviceKey(bytes);
	bytes.fill(0);
	return { key, state };
}

/**
 * Lets the workspace start as a new device, with no device paired. The old key stays where it is:
 * the folder that this one was copied from may still use it.
 */
export const forgetIdentity = async (syncDir: string): Promise<void> => {
	await rm(join(syncDir, "peers.json"), { force: true });
	await rm(join(syncDir, "state.json"), { force: true });
};

export const saveState = (syncDir: string, state: SyncState): Promise<void> =>
	writeJson(join(syncDir, "state.json"), state);
