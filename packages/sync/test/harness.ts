import { expect } from "bun:test";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sleep } from "bun";
import type { SyncTiming } from "../src/constants";
import { SyncEngine } from "../src/engine";
import type { KeyVault } from "../src/identity";
import type { SyncTransport } from "../src/transport";
import { MemoryWorkspace } from "./memory-workspace";

/** Short timers, so reconnects and expiries happen within a test. */
export const FAST_TIMING: Partial<SyncTiming> = {
	codeTtlMs: 5000,
	confirmTtlMs: 5000,
	handshakeMs: 3000,
	idleTimeoutMs: 5000,
	pingIntervalMs: 1000,
	reconnectMaxMs: 200,
	reconnectMinMs: 20,
	stableSessionMs: 100,
};

/** A keychain held in memory, so tests never touch the OS one. */
export const memoryVault = (): KeyVault => {
	const secrets = new Map<string, string>();
	return {
		get: (name) => Promise.resolve(secrets.get(name) ?? null),
		set: (name, value) => {
			secrets.set(name, value);
			return Promise.resolve();
		},
	};
};

export interface Device {
	engine: SyncEngine;
	id: string;
	name: string;
	syncDir: string;
	transport: SyncTransport;
	vault: KeyVault;
	workspace: MemoryWorkspace;
}

export const startDevice = async (
	transport: SyncTransport,
	name: string,
	timing: Partial<SyncTiming> = FAST_TIMING
): Promise<Device> => {
	const workspace = await MemoryWorkspace.create();
	const syncDir = join(workspace.root, ".ground", "sync");
	const vault = memoryVault();
	const engine = await SyncEngine.start({
		syncDir,
		timing,
		transport,
		vault,
		workspace,
	});
	await engine.setDeviceName(name);
	return {
		engine,
		id: engine.deviceId,
		name,
		syncDir,
		transport,
		vault,
		workspace,
	};
};

/** Starts sync again on a stopped device, from what it saved: key, paired devices, tombstones. */
export const restartDevice = async (device: Device): Promise<Device> => {
	const engine = await SyncEngine.start({
		syncDir: device.syncDir,
		timing: FAST_TIMING,
		transport: device.transport,
		vault: device.vault,
		workspace: device.workspace,
	});
	return { ...device, engine };
};

/** Starts devices for one test and stops them all, with their workspaces, at its end. */
export class Lab {
	readonly #devices: Device[] = [];

	async start(
		transport: SyncTransport,
		name: string,
		timing: Partial<SyncTiming> = FAST_TIMING
	): Promise<Device> {
		const device = await startDevice(transport, name, timing);
		this.#devices.push(device);
		return device;
	}

	async two(transport: SyncTransport): Promise<[Device, Device]> {
		return [
			await this.start(transport, "Desk"),
			await this.start(transport, "Laptop"),
		];
	}

	async restart(device: Device): Promise<Device> {
		const restarted = await restartDevice(device);
		this.#devices.push(restarted);
		return restarted;
	}

	async stopAll(): Promise<void> {
		const devices = this.#devices.splice(0);
		await Promise.all(devices.map((device) => device.engine.stop()));
		await Promise.all(devices.map((device) => device.workspace.dispose()));
	}
}

const POLL_MS = 10;

/** Polls until `check` holds; fails the test with `what` when it does not in time. */
export const waitFor = async (
	what: string,
	check: () => boolean,
	ms = 10_000
): Promise<void> => {
	const deadline = Date.now() + ms;
	while (!check()) {
		if (Date.now() > deadline) {
			throw new Error(`Timed out waiting for ${what}`);
		}
		// biome-ignore lint/performance/noAwaitInLoops: polls until the condition holds
		await sleep(POLL_MS);
	}
};

/** What pairing needs of a device, whatever its workspace is. */
export type Paired = Pick<Device, "engine" | "id">;

export const bothOnline = (a: Paired, b: Paired) =>
	a.engine.isOnline(b.id) && b.engine.isOnline(a.id);

/**
 * Pairs two devices the way users do: the host shows a code (or its QR payload, with `useQr`),
 * the joiner enters it, both see the same six digits and both confirm. Resolves once they are
 * paired and connected for sync.
 */
export const pair = async (
	host: Paired,
	joiner: Paired,
	useQr = false
): Promise<void> => {
	const shown = await host.engine.startPairing();
	if (shown.state !== "code") {
		throw new Error(`Pairing did not start: ${JSON.stringify(shown)}`);
	}
	const joined = await joiner.engine.joinPairing(useQr ? shown.qr : shown.code);
	await waitFor(
		"the host to show the number",
		() => host.engine.status().pairing.state === "confirm"
	);
	const hostView = host.engine.status().pairing;
	if (joined.state !== "confirm" || hostView.state !== "confirm") {
		throw new Error(`Pairing did not reach confirmation: ${joined.state}`);
	}
	expect(joined.number).toBe(hostView.number);
	expect(joined.peerId).toBe(host.id);
	expect(hostView.peerId).toBe(joiner.id);
	await host.engine.confirmPairing();
	await joiner.engine.confirmPairing();
	await waitFor(
		"both devices to be paired",
		() =>
			host.engine.status().pairing.state === "paired" &&
			joiner.engine.status().pairing.state === "paired"
	);
	await waitFor("the sync session", () => bothOnline(host, joiner));
};

/**
 * True once both devices show the page the same way. Compared by value, not as JSON text: two
 * merged Y.Maps hold the same entries but list them in the order each device received them.
 */
export const samePage = (a: Device, b: Device, id: string): boolean =>
	a.workspace.has(id) &&
	b.workspace.has(id) &&
	isDeepStrictEqual(a.workspace.snapshot(id), b.workspace.snapshot(id));
