import { afterEach, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sleep } from "bun";
import {
	isWholePairingCode,
	normalizePairingCode,
	typedPairingCode,
} from "../src/code-format";
import {
	CloseCode,
	MAX_SMALL_FRAME_BYTES,
	MAX_WRONG_PAIRING_ATTEMPTS,
	PAIR_ALPN,
	PAIRING_NONCE_BYTES,
	PAIRING_PROOF_BYTES,
	SYNC_ALPN,
} from "../src/constants";
import { FrameReader, FrameWriter } from "../src/framing";
import {
	newPairingCode,
	pairingQrPayload,
	parsePairingInput,
	renderPairingQr,
} from "../src/pairing-code";
import type { LocalEndpoint } from "../src/transport";
import { FAST_TIMING, Lab, pair, waitFor } from "./harness";
import { MemoryNetwork } from "./memory-transport";

const CODE = /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;

const lab = new Lab();
let strangers: LocalEndpoint[] = [];

/** An endpoint with a fresh key that was never paired with anyone. */
const stranger = async (network: MemoryNetwork): Promise<LocalEndpoint> => {
	const endpoint = await network.transport.bind({
		alpns: [],
		onIncoming: (link) => link.close(CloseCode.normal, "no"),
		secretKey: new Uint8Array(randomBytes(32)),
	});
	strangers.push(endpoint);
	return endpoint;
};

/** The id of the pairing endpoint a QR payload names. */
const rendezvousOf = (network: MemoryNetwork, qr: string): string => {
	const { ticket } = parsePairingInput(qr);
	if (!ticket) {
		throw new Error("No ticket in the QR payload");
	}
	return network.transport.ticketId(ticket);
};

afterEach(async () => {
	await Promise.all(strangers.map((endpoint) => endpoint.close()));
	strangers = [];
	await lab.stopAll();
});

describe("pairing codes", () => {
	test("a code is ten Crockford base32 characters in two groups", () => {
		const codes = new Set(Array.from({ length: 50 }, newPairingCode));
		expect(codes.size).toBe(50);
		for (const code of codes) {
			expect(code).toMatch(CODE);
		}
	});

	test("typed codes forgive case, spaces and look-alike letters", () => {
		expect(normalizePairingCode("7kq2m x9d4r")).toBe("7KQ2M-X9D4R");
		expect(normalizePairingCode("OIL2M-X9D4R")).toBe("0112M-X9D4R");
		expect(normalizePairingCode("7KQ2M-X9D4")).toBeNull();
		expect(normalizePairingCode("7KQ2M-X9D4U")).toBeNull();
	});

	test("a field shows a code as it is typed", () => {
		expect(typedPairingCode("7kq2m")).toBe("7KQ2M");
		expect(typedPairingCode("7kq2mx")).toBe("7KQ2M-X");
		expect(typedPairingCode(" 7kq2m x9d4r and more")).toBe("7KQ2M-X9D4R");
		expect(typedPairingCode("7KQ2M-")).toBe("7KQ2M");
		expect(typedPairingCode("7?u!")).toBe("7");
		expect(typedPairingCode(" ground-pair:7KQ2M-X9D4R:abc ")).toBe(
			"ground-pair:7KQ2M-X9D4R:abc"
		);
		expect(isWholePairingCode("7KQ2M-X9D4")).toBe(false);
		expect(isWholePairingCode("7KQ2M-X9D4R")).toBe(true);
	});

	test("a QR payload carries the code and the pairing endpoint's ticket", () => {
		const payload = pairingQrPayload("7KQ2M-X9D4R", "endpointabc");
		expect(payload).toBe("ground-pair:7KQ2M-X9D4R:endpointabc");
		expect(parsePairingInput(payload)).toEqual({
			code: "7KQ2M-X9D4R",
			ticket: "endpointabc",
		});
		expect(parsePairingInput(" 7kq2m-x9d4r ")).toEqual({ code: "7KQ2M-X9D4R" });
		expect(() => parsePairingInput("ground-pair:7KQ2M-X9D4R:")).toThrow();
		expect(() => parsePairingInput("hello")).toThrow();
		expect(renderPairingQr(payload)).toContain("<svg");
	});
});

describe("pairing devices", () => {
	test("pairs with a typed code; both confirm the same number", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		await pair(desk, laptop);
		const deskView = desk.engine.status();
		const laptopView = laptop.engine.status();
		expect(deskView.devices).toMatchObject([
			{ id: laptop.id, name: "Laptop", online: true, role: "joiner" },
		]);
		expect(laptopView.devices).toMatchObject([
			{ id: desk.id, name: "Desk", online: true, role: "host" },
		]);
		const saved = JSON.parse(
			await readFile(join(laptop.syncDir, "peers.json"), "utf8")
		);
		expect(saved.peers[0].id).toBe(desk.id);
	});

	test("pairs with the scanned QR payload", async () => {
		const network = new MemoryNetwork();
		const [desk, phone] = await lab.two(network.transport);
		await pair(desk, phone, true);
		expect(phone.engine.status().devices[0]?.id).toBe(desk.id);
	});

	test("nothing happens until both users confirm", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const shown = await desk.engine.startPairing();
		if (shown.state !== "code") {
			throw new Error("No code");
		}
		await laptop.engine.joinPairing(shown.code);
		await waitFor(
			"the host to show the number",
			() => desk.engine.status().pairing.state === "confirm"
		);
		await desk.engine.confirmPairing();
		await sleep(100);
		expect(desk.engine.status().devices).toEqual([]);
		expect(laptop.engine.status().pairing).toMatchObject({
			confirmedThere: true,
			state: "confirm",
		});
		await laptop.engine.cancelPairing();
		await waitFor(
			"the host to hear of the cancel",
			() => desk.engine.status().pairing.state === "failed"
		);
		expect(desk.engine.status().pairing).toEqual({
			reason: "cancelled",
			state: "failed",
		});
		expect(desk.engine.status().devices).toEqual([]);
		expect(laptop.engine.status().devices).toEqual([]);
	});

	test("a code nobody is showing reaches nobody", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		await desk.engine.startPairing();
		const view = await laptop.engine.joinPairing(newPairingCode());
		expect(view).toEqual({ reason: "unreachable", state: "failed" });
		expect(desk.engine.status().pairing.state).toBe("code");
	});

	test("a QR code whose ticket is not the code's endpoint is refused", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const shown = await desk.engine.startPairing();
		if (shown.state !== "code") {
			throw new Error("No code");
		}
		const forged = pairingQrPayload(shown.code, `mem:${desk.id}`);
		const view = await laptop.engine.joinPairing(forged);
		expect(view).toEqual({ reason: "wrong-code", state: "failed" });
	});

	test("wrong proofs are refused and burn the code", async () => {
		const network = new MemoryNetwork();
		const desk = await lab.start(network.transport, "Desk");
		const shown = await desk.engine.startPairing();
		if (shown.state !== "code") {
			throw new Error("No code");
		}
		const { ticket } = parsePairingInput(shown.qr);
		if (!ticket) {
			throw new Error("No ticket in the QR payload");
		}
		const rendezvousId = network.transport.ticketId(ticket);
		const attacker = await stranger(network);
		for (let attempt = 0; attempt < MAX_WRONG_PAIRING_ATTEMPTS; attempt += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each wrong guess must land before the next one counts
			const link = await attacker.connect(rendezvousId, ticket, PAIR_ALPN);
			const bi = await link.openBi();
			const writer = new FrameWriter(bi.send);
			const reader = new FrameReader(bi.recv, MAX_SMALL_FRAME_BYTES);
			await writer.send({
				commit: new Uint8Array(PAIRING_PROOF_BYTES),
				type: "pair-commit",
			});
			expect((await reader.next())?.type).toBe("pair-challenge");
			await writer.send({
				deviceName: "Guesser",
				nonce: new Uint8Array(PAIRING_NONCE_BYTES),
				proof: new Uint8Array(PAIRING_PROOF_BYTES),
				ticket: attacker.ticket(),
				type: "pair-request",
			});
			expect(await reader.next()).toEqual({
				reason: "wrong-code",
				type: "pair-reject",
			});
			link.close(CloseCode.normal, "done");
		}
		await waitFor(
			"the code to be burned",
			() => desk.engine.status().pairing.state === "failed"
		);
		expect(desk.engine.status().pairing).toEqual({
			reason: "too-many-attempts",
			state: "failed",
		});
		expect(desk.engine.status().devices).toEqual([]);
	});

	test("an unused code expires and its endpoint goes away", async () => {
		const network = new MemoryNetwork();
		const desk = await lab.start(network.transport, "Desk", {
			...FAST_TIMING,
			codeTtlMs: 200,
		});
		const laptop = await lab.start(network.transport, "Laptop");
		const shown = await desk.engine.startPairing();
		if (shown.state !== "code") {
			throw new Error("No code");
		}
		expect(network.isBound(rendezvousOf(network, shown.qr))).toBe(true);
		await waitFor(
			"the code to expire",
			() => desk.engine.status().pairing.state === "failed"
		);
		expect(desk.engine.status().pairing).toEqual({
			reason: "expired",
			state: "failed",
		});
		expect(network.isBound(rendezvousOf(network, shown.qr))).toBe(false);
		expect(await laptop.engine.joinPairing(shown.code)).toEqual({
			reason: "unreachable",
			state: "failed",
		});
		expect(desk.engine.status().devices).toEqual([]);
		expect(laptop.engine.status().devices).toEqual([]);
	});

	test("a code is spent by the first device that proves it", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		const phone = await lab.start(network.transport, "Phone");
		const shown = await desk.engine.startPairing();
		if (shown.state !== "code") {
			throw new Error("No code");
		}
		expect((await laptop.engine.joinPairing(shown.code)).state).toBe("confirm");
		await waitFor(
			"the host to show the number",
			() => desk.engine.status().pairing.state === "confirm"
		);
		expect((await phone.engine.joinPairing(shown.code)).state).toBe("failed");
		expect(desk.engine.status().pairing).toMatchObject({
			peerId: laptop.id,
			state: "confirm",
		});
		await desk.engine.confirmPairing();
		await laptop.engine.confirmPairing();
		await waitFor(
			"both devices to be paired",
			() =>
				desk.engine.status().pairing.state === "paired" &&
				laptop.engine.status().pairing.state === "paired"
		);
		await waitFor(
			"the pairing endpoint to close",
			() => !network.isBound(rendezvousOf(network, shown.qr))
		);
		expect(await phone.engine.joinPairing(shown.code)).toEqual({
			reason: "unreachable",
			state: "failed",
		});
		expect(desk.engine.status().devices.map((d) => d.id)).toEqual([laptop.id]);
		expect(laptop.engine.status().devices.map((d) => d.id)).toEqual([desk.id]);
		expect(phone.engine.status().devices).toEqual([]);
	});

	test("a confirmation nobody completes expires on both devices", async () => {
		const network = new MemoryNetwork();
		const desk = await lab.start(network.transport, "Desk", {
			...FAST_TIMING,
			confirmTtlMs: 500,
		});
		const laptop = await lab.start(network.transport, "Laptop");
		const shown = await desk.engine.startPairing();
		if (shown.state !== "code") {
			throw new Error("No code");
		}
		expect((await laptop.engine.joinPairing(shown.code)).state).toBe("confirm");
		await laptop.engine.confirmPairing();
		await waitFor(
			"the confirmation to expire on both devices",
			() =>
				desk.engine.status().pairing.state === "failed" &&
				laptop.engine.status().pairing.state === "failed"
		);
		const expired = { reason: "expired", state: "failed" } as const;
		expect(desk.engine.status().pairing).toEqual(expired);
		expect(laptop.engine.status().pairing).toEqual(expired);
		expect(desk.engine.status().devices).toEqual([]);
		expect(laptop.engine.status().devices).toEqual([]);
	});

	test("a device that is not paired cannot open a sync connection", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		await pair(desk, laptop);
		const link = await (await stranger(network)).connect(
			desk.id,
			`mem:${desk.id}`,
			SYNC_ALPN
		);
		expect(await link.closed()).toEqual({
			byPeer: true,
			code: CloseCode.notPaired,
		});
		expect(desk.engine.status().devices.map((d) => d.id)).toEqual([laptop.id]);
	});

	test("removing a device unpairs it on both sides", async () => {
		const network = new MemoryNetwork();
		const [desk, laptop] = await lab.two(network.transport);
		await pair(desk, laptop);
		expect(await desk.engine.removeDevice(laptop.id)).toBe(true);
		await waitFor(
			"the laptop to forget the desk",
			() => laptop.engine.status().devices.length === 0
		);
		expect(desk.engine.status().devices).toEqual([]);
		await sleep(100);
		expect(desk.engine.isOnline(laptop.id)).toBe(false);
		expect(laptop.engine.isOnline(desk.id)).toBe(false);
	});
});
