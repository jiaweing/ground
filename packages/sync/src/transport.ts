/**
 * The network under sync. `iroh-transport.ts` implements it on iroh (QUIC, dial by key, hole
 * punching, relays); tests use an in-memory one; a sidecar on the `iroh` crate could drop in.
 * Every connection is authenticated: `remoteId` is the peer's public key, proven by the handshake.
 */

export interface RecvStream {
	/** Up to `limit` bytes, or null at the end of the stream. */
	read: (limit: number) => Promise<Uint8Array | null>;
	/** Exactly `size` bytes, or null when the stream ended cleanly before the first one. Throws when it ends part way. */
	readExact: (size: number) => Promise<Uint8Array | null>;
	/** Asks the sender to stop; used to refuse a stream. */
	stop: () => void;
}

export interface SendStream {
	/** Ends the stream after everything written so far. */
	finish: () => Promise<void>;
	write: (bytes: Uint8Array) => Promise<void>;
}

export interface BiStream {
	recv: RecvStream;
	send: SendStream;
}

export interface CloseInfo {
	/** True when the peer closed it; false for a local close or a lost network. */
	byPeer: boolean;
	code: number;
}

/** One authenticated connection to a peer. */
export interface Link {
	acceptBi: () => Promise<BiStream>;
	acceptUni: () => Promise<RecvStream>;
	/** Idempotent; never throws. */
	close: (code: number, reason: string) => void;
	/** Resolves once the connection is closed, whoever closed it. */
	closed: () => Promise<CloseInfo>;
	openBi: () => Promise<BiStream>;
	openUni: () => Promise<SendStream>;
	readonly remoteId: string;
}

export type IncomingHandler = (link: Link, alpn: string) => void;

export interface BindOptions {
	/** The only protocols the endpoint accepts. */
	alpns: string[];
	/** A short-lived endpoint (pairing): any free port, even when the transport has a fixed one. */
	ephemeral?: boolean;
	onIncoming: IncomingHandler;
	/** 32 bytes; the endpoint id is its public key. */
	secretKey: Uint8Array;
}

export interface LocalEndpoint {
	close: () => Promise<void>;
	/** Dials a peer by id; `ticket` adds addresses, otherwise discovery finds them. */
	connect: (
		peerId: string,
		ticket: string | undefined,
		alpn: string
	) => Promise<Link>;
	readonly id: string;
	/** Resolves true once the endpoint can be reached from outside, false after the timeout. */
	online: (timeoutMs: number) => Promise<boolean>;
	relayUrl: () => string | null;
	/** The latest known addresses of a peer as a ticket, or null. */
	remoteTicket: (peerId: string) => Promise<string | null>;
	/** A ticket others can dial: this id plus relay and direct addresses. */
	ticket: () => string;
}

export interface SyncTransport {
	bind: (options: BindOptions) => Promise<LocalEndpoint>;
	/** The endpoint id a secret key gives, without binding. */
	endpointId: (secretKey: Uint8Array) => string;
	/** The endpoint id inside a ticket; throws when the ticket is malformed. */
	ticketId: (ticket: string) => string;
}
