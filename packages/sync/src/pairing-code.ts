import { randomBytes } from "node:crypto";
import { blake3 } from "@noble/hashes/blake3.js";
import {
	createEncoder,
	toUint8Array,
	writeVarString,
	writeVarUint8Array,
} from "lib0/encoding";
import { renderSVG } from "uqr";
import { utf8 } from "./bytes";
import { PAIR_ALPN } from "./constants";

/** Crockford base32: no I, L, O or U, so a typed code survives being read aloud. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 10 characters, 50 bits: far beyond guessing in the code's lifetime, short enough to type. */
const CODE_CHARS = 10;
/** The low 5 bits of a byte: one of the 32 characters, each equally likely. */
const FIVE_BITS = 0b1_1111;
const GROUP_CHARS = 5;
const QR_PREFIX = "ground-pair:";
const SAS_MODULUS = 1_000_000;
const SAS_DIGITS = 6;
const SAS_GROUP = 3;
const NOT_A_CODE = "This is not a Ground pairing code";
const SEPARATORS = /[\s-]+/g;
const CROCKFORD_ALIASES: Record<string, string> = { I: "1", L: "1", O: "0" };

const group = (chars: string) =>
	`${chars.slice(0, GROUP_CHARS)}-${chars.slice(GROUP_CHARS)}`;

/** A fresh one-time code such as `7KQ2M-X9D4R`. */
export const newPairingCode = (): string => {
	let chars = "";
	for (const byte of randomBytes(CODE_CHARS)) {
		// biome-ignore lint/suspicious/noBitwiseOperators: a mask keeps every character equally likely
		chars += ALPHABET[byte & FIVE_BITS];
	}
	return group(chars);
};

/** The canonical form of a typed code, or null when it cannot be one. */
export const normalizePairingCode = (input: string): string | null => {
	let chars = "";
	for (const char of input.replace(SEPARATORS, "").toUpperCase()) {
		const mapped = CROCKFORD_ALIASES[char] ?? char;
		if (!ALPHABET.includes(mapped)) {
			return null;
		}
		chars += mapped;
	}
	return chars.length === CODE_CHARS ? group(chars) : null;
};

export interface PairingInput {
	code: string;
	/** From a QR code: the pairing endpoint's addresses, so no discovery is needed. */
	ticket?: string;
}

/** The QR code carries the code plus the pairing endpoint's ticket. */
export const pairingQrPayload = (code: string, ticket: string): string =>
	`${QR_PREFIX}${code}:${ticket}`;

/** Reads a typed code or a scanned QR payload. */
export const parsePairingInput = (input: string): PairingInput => {
	const text = input.trim();
	if (text.startsWith(QR_PREFIX)) {
		const body = text.slice(QR_PREFIX.length);
		const split = body.indexOf(":");
		const code = split > 0 ? normalizePairingCode(body.slice(0, split)) : null;
		const ticket = body.slice(split + 1);
		if (!(code && ticket)) {
			throw new Error(NOT_A_CODE);
		}
		return { code, ticket };
	}
	const code = normalizePairingCode(text);
	if (!code) {
		throw new Error(NOT_A_CODE);
	}
	return { code };
};

/** An SVG of the QR code for the pairing screen. */
export const renderPairingQr = (payload: string): string =>
	renderSVG(payload, { border: 2, ecc: "M" });

export interface PairingKeys {
	/** Key of the proofs both sides exchange. */
	macKey: Uint8Array;
	/** Secret key of the pairing endpoint; its public key is where the joiner dials. */
	rendezvousSecret: Uint8Array;
}

/** Both devices derive the same keys from the code; nothing about them goes on the wire. */
export const derivePairingKeys = (code: string): PairingKeys => {
	const material = utf8(code.replace(SEPARATORS, ""));
	return {
		macKey: blake3(material, { context: utf8(`${PAIR_ALPN} proof key`) }),
		rendezvousSecret: blake3(material, {
			context: utf8(`${PAIR_ALPN} rendezvous key`),
		}),
	};
};

/** Everything one pairing handshake binds its proofs to. */
export interface PairingTranscript {
	hostNonce: Uint8Array;
	/** The joiner's device id, authenticated by the connection itself. */
	joinerId: string;
	joinerNonce: Uint8Array;
	rendezvousId: string;
}

const mac = (
	key: Uint8Array,
	label: string,
	transcript: PairingTranscript,
	hostId: string
): Uint8Array => {
	const encoder = createEncoder();
	writeVarString(encoder, PAIR_ALPN);
	writeVarString(encoder, label);
	writeVarString(encoder, transcript.rendezvousId);
	writeVarString(encoder, transcript.joinerId);
	writeVarString(encoder, hostId);
	writeVarUint8Array(encoder, transcript.hostNonce);
	writeVarUint8Array(encoder, transcript.joinerNonce);
	return blake3(toUint8Array(encoder), { key });
};

/** Sent by the joiner: proves it knows the code, bound to its id and both fresh nonces. */
export const joinerProof = (key: Uint8Array, transcript: PairingTranscript) =>
	mac(key, "join", transcript, "");

/** Sent by the host: proves it made the code and vouches for its device id. */
export const hostProof = (
	key: Uint8Array,
	transcript: PairingTranscript,
	hostId: string
) => mac(key, "host", transcript, hostId);

/** Six digits both screens show; the users check they match before confirming. */
export const confirmationNumber = (
	key: Uint8Array,
	transcript: PairingTranscript,
	hostId: string
): string => {
	const digest = mac(key, "confirm", transcript, hostId);
	const value =
		new DataView(digest.buffer, digest.byteOffset).getUint32(0) % SAS_MODULUS;
	const digits = value.toString().padStart(SAS_DIGITS, "0");
	return `${digits.slice(0, SAS_GROUP)} ${digits.slice(SAS_GROUP)}`;
};
