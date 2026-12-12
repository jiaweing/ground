import { randomBytes } from "node:crypto";
import { blake3 } from "@noble/hashes/blake3.js";
import { withTimeout } from "./async";
import { constantTimeEqual, utf8 } from "./bytes";
import {
	CloseCode,
	MAX_SMALL_FRAME_BYTES,
	PAIR_ALPN,
	PAIRING_NONCE_BYTES,
} from "./constants";
import { FrameReader, FrameWriter } from "./framing";
import type { MessageOf, MessageType, PairRejectReason } from "./messages";
import {
	confirmationNumber,
	derivePairingKeys,
	hostProof,
	joinerProof,
	type PairingInput,
	type PairingKeys,
	type PairingTranscript,
} from "./pairing-code";
import type { BiStream, Link, LocalEndpoint, SyncTransport } from "./transport";

/** Why a pairing ended; the app words each one itself. */
export const pairingFailures = [
	"busy",
	"cancelled",
	"expired",
	"lost",
	"protocol",
	"save-failed",
	"self",
	"too-many-attempts",
	"unreachable",
	"wrong-code",
] as const;
export type PairingFailure = (typeof pairingFailures)[number];

export class PairingError extends Error {
	readonly reason: PairingFailure;

	constructor(reason: PairingFailure) {
		super(`Pairing failed: ${reason}`);
		this.reason = reason;
	}
}

export const failureOf = (error: unknown): PairingFailure =>
	error instanceof PairingError ? error.reason : "lost";

/** How long a refusing side waits for the peer to read the refusal and hang up. */
const REJECT_LINGER_MS = 5000;
const COMMIT_CONTEXT = utf8(`${PAIR_ALPN} nonce commitment`);

/** A handshake that passed key confirmation; both users still have to confirm the number. */
export interface PairingChannel {
	link: Link;
	/** The six digits both screens show. */
	number: string;
	peerId: string;
	peerName: string;
	/** The peer's main endpoint, to dial it once paired. */
	peerTicket: string;
	reader: FrameReader;
	writer: FrameWriter;
}

export interface HandshakeContext {
	deviceId: string;
	deviceName: string;
	/** Limit on each step: the dial and every message. */
	stepMs: number;
	/** This device's main endpoint ticket, so the peer can dial it once paired. */
	ticket: string;
	transport: SyncTransport;
}

/** The host decides, per handshake, whether it may take the code and whether to count a miss. */
export interface HostGate {
	/** Takes the code for this handshake; false when another one already did or it was burned. */
	claim: () => boolean;
	/** A proof failed: counts towards burning the code. */
	wrongCode: () => void;
}

/** The joiner commits to its nonce before seeing the host's, so neither side can steer the number. */
const commitTo = (nonce: Uint8Array) =>
	blake3(nonce, { context: COMMIT_CONTEXT });

const channelOf = (bi: BiStream) => ({
	reader: new FrameReader(bi.recv, MAX_SMALL_FRAME_BYTES),
	writer: new FrameWriter(bi.send),
});

/** Reads the next message, which must be `type`; a refusal from the peer ends the handshake. */
export const expectMessage = async <T extends MessageType>(
	reader: FrameReader,
	type: T,
	ms: number
): Promise<MessageOf<T>> => {
	const message = await withTimeout(reader.next(), ms, "timeout").catch(() => {
		throw new PairingError("lost");
	});
	if (message?.type === "pair-reject") {
		throw new PairingError(message.reason);
	}
	if (message?.type !== type) {
		throw new PairingError(message ? "protocol" : "lost");
	}
	return message as MessageOf<T>;
};

/** Tells the peer why, gives it a moment to read that, then hangs up. Never throws. */
export const refuse = async (
	link: Link,
	writer: FrameWriter,
	reason: PairRejectReason
): Promise<void> => {
	try {
		await writer.send({ reason, type: "pair-reject" });
		await writer.finish();
		await withTimeout(link.closed(), REJECT_LINGER_MS, "linger");
	} catch {
		// The peer is gone or slow; closing below is all that is left to do.
	} finally {
		link.close(CloseCode.normal, reason);
	}
};

const toWire = (reason: PairingFailure): PairRejectReason => {
	switch (reason) {
		case "busy":
		case "cancelled":
		case "expired":
		case "wrong-code":
			return reason;
		default:
			return "protocol";
	}
};

const ticketBelongsTo = (
	transport: SyncTransport,
	ticket: string,
	id: string
) => {
	try {
		return transport.ticketId(ticket) === id;
	} catch {
		return false;
	}
};

/**
 * The host's side, on its pairing endpoint: challenge, check the joiner's proof, then prove the
 * code back. A wrong proof is counted and refused before anything about this device is sent.
 */
export async function hostHandshake(
	link: Link,
	keys: PairingKeys,
	rendezvousId: string,
	context: HandshakeContext,
	gate: HostGate
): Promise<PairingChannel> {
	const { reader, writer } = channelOf(
		await withTimeout(link.acceptBi(), context.stepMs, "timeout").catch(() => {
			throw new PairingError("lost");
		})
	);
	try {
		const { commit } = await expectMessage(
			reader,
			"pair-commit",
			context.stepMs
		);
		const hostNonce = new Uint8Array(randomBytes(PAIRING_NONCE_BYTES));
		await writer.send({ nonce: hostNonce, type: "pair-challenge" });
		const request = await expectMessage(reader, "pair-request", context.stepMs);
		const transcript: PairingTranscript = {
			hostNonce,
			joinerId: link.remoteId,
			joinerNonce: request.nonce,
			rendezvousId,
		};
		const proven =
			constantTimeEqual(commitTo(request.nonce), commit) &&
			constantTimeEqual(request.proof, joinerProof(keys.macKey, transcript));
		if (!proven) {
			gate.wrongCode();
			throw new PairingError("wrong-code");
		}
		if (
			link.remoteId === context.deviceId ||
			!ticketBelongsTo(context.transport, request.ticket, link.remoteId)
		) {
			throw new PairingError("protocol");
		}
		if (!gate.claim()) {
			throw new PairingError("busy");
		}
		await writer.send({
			deviceId: context.deviceId,
			deviceName: context.deviceName,
			proof: hostProof(keys.macKey, transcript, context.deviceId),
			ticket: context.ticket,
			type: "pair-accept",
		});
		return {
			link,
			number: confirmationNumber(keys.macKey, transcript, context.deviceId),
			peerId: link.remoteId,
			peerName: request.deviceName,
			peerTicket: request.ticket,
			reader,
			writer,
		};
	} catch (error) {
		const reason = failureOf(error);
		await refuse(link, writer, reason === "lost" ? "protocol" : toWire(reason));
		throw error instanceof PairingError ? error : new PairingError(reason);
	}
}

/**
 * The joiner's side: dial the pairing endpoint the code names, prove the code, and check the
 * host's proof, which also vouches for the device id the host gives.
 */
export async function joinHandshake(
	endpoint: LocalEndpoint,
	input: PairingInput,
	context: HandshakeContext
): Promise<PairingChannel> {
	const keys = derivePairingKeys(input.code);
	const rendezvousId = context.transport.endpointId(keys.rendezvousSecret);
	if (
		input.ticket &&
		!ticketBelongsTo(context.transport, input.ticket, rendezvousId)
	) {
		throw new PairingError("wrong-code");
	}
	const link = await withTimeout(
		endpoint.connect(rendezvousId, input.ticket, PAIR_ALPN),
		context.stepMs,
		"timeout",
		(late) => late.close(CloseCode.normal, "gave up")
	).catch(() => {
		throw new PairingError("unreachable");
	});
	try {
		const { reader, writer } = channelOf(await link.openBi());
		const joinerNonce = new Uint8Array(randomBytes(PAIRING_NONCE_BYTES));
		await writer.send({ commit: commitTo(joinerNonce), type: "pair-commit" });
		const challenge = await expectMessage(
			reader,
			"pair-challenge",
			context.stepMs
		);
		const transcript: PairingTranscript = {
			hostNonce: challenge.nonce,
			joinerId: endpoint.id,
			joinerNonce,
			rendezvousId,
		};
		await writer.send({
			deviceName: context.deviceName,
			nonce: joinerNonce,
			proof: joinerProof(keys.macKey, transcript),
			ticket: context.ticket,
			type: "pair-request",
		});
		const accept = await expectMessage(reader, "pair-accept", context.stepMs);
		const expected = hostProof(keys.macKey, transcript, accept.deviceId);
		if (!constantTimeEqual(accept.proof, expected)) {
			await refuse(link, writer, "protocol");
			throw new PairingError("protocol");
		}
		if (accept.deviceId === endpoint.id) {
			await refuse(link, writer, "protocol");
			throw new PairingError("self");
		}
		if (!ticketBelongsTo(context.transport, accept.ticket, accept.deviceId)) {
			await refuse(link, writer, "protocol");
			throw new PairingError("protocol");
		}
		return {
			link,
			number: confirmationNumber(keys.macKey, transcript, accept.deviceId),
			peerId: accept.deviceId,
			peerName: accept.deviceName,
			peerTicket: accept.ticket,
			reader,
			writer,
		};
	} catch (error) {
		link.close(CloseCode.normal, "pairing failed");
		throw error instanceof PairingError ? error : new PairingError("lost");
	}
}
