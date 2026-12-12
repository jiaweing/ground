/** ALPN for document and asset sync between paired devices. */
export const SYNC_ALPN = "ground/sync/1";
/** ALPN for the pairing handshake, served only by a short-lived pairing endpoint. */
export const PAIR_ALPN = "ground/pair/1";
export const PROTOCOL_VERSION = 1;

/** Largest frame on the sync stream; a Yjs update or a manifest batch must fit. */
export const MAX_FRAME_BYTES = 16 * 1024 * 1024;
/** Largest frame on pairing and asset streams, which carry only small messages. */
export const MAX_SMALL_FRAME_BYTES = 64 * 1024;
export const MAX_ASSET_BYTES = 256 * 1024 * 1024;
export const ASSET_CHUNK_BYTES = 256 * 1024;
/** Assets sent and received at once per peer. */
export const ASSET_TRANSFERS_PER_PEER = 4;
/** Entries per manifest frame (tombstones, docs, assets). */
export const MANIFEST_BATCH = 500;
export const MAX_DEVICE_NAME = 64;
export const MAX_TICKET_LENGTH = 2048;
export const PAIRING_NONCE_BYTES = 16;
export const PAIRING_PROOF_BYTES = 32;

/** Wait for the next part of a frame or an asset once it has started. */
export const STREAM_STALL_MS = 30_000;
/** Wait for a home relay before the status reports none. */
export const RELAY_WAIT_MS = 30_000;

/** Application close codes. */
export const CloseCode = {
	busy: 429,
	duplicate: 409,
	normal: 0,
	notPaired: 403,
	protocol: 400,
	shutdown: 503,
	unpaired: 410,
} as const;

/** Timeouts and intervals; tests shorten them. */
export interface SyncTiming {
	/** How long a pairing code stays valid. */
	codeTtlMs: number;
	/** How long both users have to compare and confirm the number. */
	confirmTtlMs: number;
	/** Each step of a handshake: dial, hello, each pairing message. */
	handshakeMs: number;
	/** A peer that sends nothing for this long is dropped. */
	idleTimeoutMs: number;
	pingIntervalMs: number;
	reconnectMaxMs: number;
	reconnectMinMs: number;
	/** A session that lasted this long resets the reconnect backoff. */
	stableSessionMs: number;
}

export const DEFAULT_TIMING: SyncTiming = {
	codeTtlMs: 10 * 60 * 1000,
	confirmTtlMs: 2 * 60 * 1000,
	handshakeMs: 20_000,
	idleTimeoutMs: 45_000,
	pingIntervalMs: 15_000,
	reconnectMaxMs: 60_000,
	reconnectMinMs: 1000,
	stableSessionMs: 10_000,
};

/** Wrong codes a pairing endpoint takes before the code is burned. */
export const MAX_WRONG_PAIRING_ATTEMPTS = 3;
/** Pairing handshakes in flight at once on one pairing endpoint. */
export const MAX_PAIRING_HANDSHAKES = 2;

export const KEYCHAIN_SERVICE = "app.ground.sync";
/** The desktop app's identifier, which names its data folder. */
export const APP_IDENTIFIER = "ai.amajor.ground";
