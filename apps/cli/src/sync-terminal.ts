import { createInterface } from "node:readline";
import type { DeviceStatus } from "@ground/sync/engine";
import type { FolderSync } from "@ground/sync/folder-sync";
import type { PairingView } from "@ground/sync/pairing";
import type { PairingFailure } from "@ground/sync/pairing-handshake";
import { PageError } from "./folder";

/** How long `unpair` waits for the other device, to tell it at once. */
const REACH_MS = 5000;
const YES = /^y(es)?$/i;

const FAILURES: Record<PairingFailure, string> = {
	busy: "That device is already pairing with another one. Try again.",
	cancelled: "Pairing was cancelled on the other device.",
	expired: "The code ran out of time. Try again with a new one.",
	lost: "The connection dropped. Check that both devices are online.",
	protocol:
		"The two devices run different versions of Ground. Update both of them.",
	"save-failed":
		"Paired, but this device could not save it. Check that the folder is writable.",
	self: "That code is from this device. Enter it on the other one.",
	"too-many-attempts":
		"Too many wrong codes. Make a new code on the other device.",
	unreachable:
		"Could not reach the other device. Check that both are online and the code is right.",
	"wrong-code": "That code did not match. Check it and try again.",
};

const say = (line: string) => process.stdout.write(`${line}\n`);

/** Resolves once the pairing is in one of these states. */
const until = <State extends PairingView["state"]>(
	{ engine }: FolderSync,
	...states: State[]
): Promise<Extract<PairingView, { state: State }>> =>
	new Promise((resolve) => {
		const look = () => {
			const { pairing } = engine.status();
			if (states.some((state) => state === pairing.state)) {
				stop();
				resolve(pairing as Extract<PairingView, { state: State }>);
			}
		};
		const stop = engine.onChange(look);
		look();
	});

/** One line from the keyboard, or null when `signal` ends the question first. */
const ask = (question: string, signal: AbortSignal): Promise<string | null> =>
	new Promise((resolve) => {
		const lines = createInterface({ input: process.stdin });
		process.stdout.write(question);
		const end = (answer: string | null) => {
			resolve(answer);
			lines.close();
		};
		lines.once("line", end);
		lines.once("close", () => resolve(""));
		signal.addEventListener("abort", () => {
			say("");
			end(null);
		});
	});

const failed = ({ reason }: { reason: PairingFailure }) =>
	new PageError(FAILURES[reason]);

/** Shows a code, or takes the one of the other device, and pairs once both people said yes. */
export const pairInTerminal = async (
	sync: FolderSync,
	code: string | undefined
): Promise<void> => {
	const { engine } = sync;
	if (code) {
		say("Connecting to the other device");
		await engine.joinPairing(code);
	} else {
		const view = await engine.startPairing();
		if (view.state === "code") {
			say(`Code: ${view.code}\n`);
			say("Enter it on the other device within 10 minutes:");
			say("  in Ground      Settings > Sync > Enter a code");
			say(`  in a terminal  ground pair ${view.code}\n`);
		}
	}
	const ready = await until(sync, "confirm", "failed");
	if (ready.state === "failed") {
		throw failed(ready);
	}
	say(`Pairing with ${ready.peerName}`);
	say(`Number: ${ready.number}`);
	const question = new AbortController();
	const ending = until(sync, "failed", "paired").then((view) => {
		question.abort();
		return view;
	});
	const answer = await ask(
		"Does the other device show the same number? [y/N] ",
		question.signal
	);
	if (answer !== null) {
		if (!YES.test(answer.trim())) {
			await engine.cancelPairing();
			throw new PageError("Not paired.");
		}
		const view = await engine.confirmPairing();
		if (view.state === "confirm") {
			say(`Waiting for ${ready.peerName}`);
		}
	}
	const end = await ending;
	if (end.state === "failed") {
		throw failed(end);
	}
	say(`Paired with ${end.peerName}`);
};

/** Says what changes, until the program is stopped. */
export const syncInTerminal = (
	sync: FolderSync,
	root: string
): Promise<void> => {
	if (sync.status().devices.length === 0) {
		throw new PageError(
			'This folder has no paired device yet. Run "ground pair" in it.'
		);
	}
	say(`Syncing ${root}. Press Ctrl+C to stop.`);
	const online = new Map<string, boolean>();
	const problems = new Set<string>();
	let paused = false;
	const report = () => {
		const { devices, files } = sync.status();
		for (const { id, name, online: isOnline } of devices) {
			if (online.get(id) !== isOnline) {
				online.set(id, isOnline);
				say(`${name} is ${isOnline ? "online" : "offline"}`);
			}
		}
		for (const { path, reason } of files.problems) {
			if (!problems.has(path)) {
				problems.add(path);
				say(`Not synced: ${path} (${reason})`);
			}
		}
		if (files.paused !== paused) {
			({ paused } = files);
			say(
				paused
					? "Paused: the notes are not in the folder now"
					: "The notes are back, syncing again"
			);
		}
	};
	sync.onChange(report);
	report();
	return new Promise(() => {
		// Ctrl+C ends it.
	});
};

const findDevice = (devices: DeviceStatus[], name: string): DeviceStatus => {
	const found = devices.filter(
		(device) =>
			device.id === name || device.name.toLowerCase() === name.toLowerCase()
	);
	const [device] = found;
	if (!device) {
		const known = devices.map((one) => one.name).join(", ");
		throw new PageError(
			known
				? `No paired device is called "${name}". Paired: ${known}.`
				: "This folder has no paired device."
		);
	}
	if (found.length > 1) {
		throw new PageError(
			`${found.length} devices are called "${name}". Use one of these instead: ${found.map((one) => one.id).join(", ")}`
		);
	}
	return device;
};

/** Forgets a device. Notes that are on it stay there. */
export const unpair = async (
	sync: FolderSync,
	name: string | undefined
): Promise<void> => {
	const { engine } = sync;
	if (!name) {
		throw new PageError('Missing a device name. Run "ground help".');
	}
	const device = findDevice(engine.status().devices, name);
	await new Promise<void>((resolve) => {
		const timer = setTimeout(resolve, REACH_MS);
		const look = () => {
			if (engine.isOnline(device.id)) {
				clearTimeout(timer);
				resolve();
			}
		};
		engine.onChange(look);
		look();
	});
	await engine.removeDevice(device.id);
	say(`Removed ${device.name}. The notes on it stay there.`);
};
