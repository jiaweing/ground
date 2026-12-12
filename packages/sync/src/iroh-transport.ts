import {
	type Connection,
	Endpoint,
	EndpointAddr,
	EndpointId,
	EndpointTicket,
	type RecvStream as IrohRecv,
	type SendStream as IrohSend,
	presetMinimal,
	presetN0,
	SecretKey,
} from "@number0/iroh";
import { withTimeout } from "./async";
import { fromUtf8, utf8 } from "./bytes";
import type {
	BindOptions,
	CloseInfo,
	Link,
	LocalEndpoint,
	RecvStream,
	SendStream,
	SyncTransport,
} from "./transport";

/**
 * With "n0", the endpoint uses n0's public relays and DNS discovery, so devices find each other by
 * id behind NAT. With "local" it uses no relay and no discovery, and peers dial the direct
 * addresses in their tickets (one LAN, tests).
 */
export type NetworkMode = "n0" | "local";

export interface IrohTransportOptions {
	/** `host:port` to bind; any free port when omitted. */
	bindAddr?: string;
	mode: NetworkMode;
}

/** The binding passes bytes as plain number arrays. */
const toWire = (bytes: Uint8Array): number[] => Array.from(bytes);
const fromWire = (values: number[]): Uint8Array => Uint8Array.from(values);
const wireAlpn = (alpn: string) => toWire(utf8(alpn));

const CLEAN_END = /FinishedEarly\(0\)/;
const CLOSE_CODE = /\(code (\d+)\)/;
const CLOSED_BY_PEER = /^closed by peer/;

const recvStream = (recv: IrohRecv): RecvStream => ({
	async read(limit) {
		const bytes = await recv.read(limit);
		return bytes.length === 0 ? null : fromWire(bytes);
	},
	async readExact(size) {
		try {
			return fromWire(await recv.readExact(size));
		} catch (error) {
			if (error instanceof Error && CLEAN_END.test(error.message)) {
				return null;
			}
			throw error;
		}
	},
	stop() {
		recv.stop(0n).catch(() => undefined);
	},
});

const sendStream = (send: IrohSend): SendStream => ({
	finish: () => send.finish(),
	write: (bytes) => send.writeAll(toWire(bytes)),
});

const closeInfo = (reason: string): CloseInfo => ({
	byPeer: CLOSED_BY_PEER.test(reason),
	code: Number(CLOSE_CODE.exec(reason)?.[1] ?? 0),
});

const link = (conn: Connection): Link => ({
	async acceptBi() {
		const bi = await conn.acceptBi();
		return { recv: recvStream(bi.recv), send: sendStream(bi.send) };
	},
	async acceptUni() {
		return recvStream(await conn.acceptUni());
	},
	close(code, reason) {
		try {
			conn.close(BigInt(code), toWire(utf8(reason)));
		} catch {
			// Already closed.
		}
	},
	async closed() {
		return closeInfo(await conn.closed());
	},
	async openBi() {
		const bi = await conn.openBi();
		return { recv: recvStream(bi.recv), send: sendStream(bi.send) };
	},
	async openUni() {
		return sendStream(await conn.openUni());
	},
	remoteId: conn.remoteId().toString(),
});

type Incoming = NonNullable<Awaited<ReturnType<Endpoint["acceptNext"]>>>;

const accept = async (
	incoming: Incoming,
	onIncoming: BindOptions["onIncoming"]
): Promise<void> => {
	const accepting = await incoming.accept();
	const alpn = fromUtf8(fromWire(await accepting.alpn()));
	onIncoming(link(await accepting.connect()), alpn);
};

class IrohEndpoint implements LocalEndpoint {
	readonly #endpoint: Endpoint;
	readonly #mode: NetworkMode;

	constructor(endpoint: Endpoint, mode: NetworkMode) {
		this.#endpoint = endpoint;
		this.#mode = mode;
	}

	get id(): string {
		return this.#endpoint.id().toString();
	}

	ticket(): string {
		return EndpointTicket.fromAddr(this.#endpoint.addr()).toString();
	}

	relayUrl(): string | null {
		return this.#endpoint.addr().relayUrl();
	}

	online(timeoutMs: number): Promise<boolean> {
		if (this.#mode === "local") {
			return Promise.resolve(true);
		}
		return withTimeout(
			this.#endpoint.online().then(() => true),
			timeoutMs,
			"offline"
		).catch(() => false);
	}

	async connect(
		peerId: string,
		ticket: string | undefined,
		alpn: string
	): Promise<Link> {
		const id = EndpointId.fromString(peerId);
		let addr = new EndpointAddr(id, null, []);
		if (!ticket && this.#mode === "local") {
			// Without discovery an id alone cannot be dialed; iroh would only time out.
			throw new Error("No address for this device");
		}
		if (ticket) {
			const fromTicket = EndpointTicket.fromString(ticket).endpointAddr();
			if (!fromTicket.id().equals(id)) {
				throw new Error("The ticket belongs to a different device");
			}
			addr = fromTicket;
		}
		return link(await this.#endpoint.connect(addr, wireAlpn(alpn)));
	}

	async remoteTicket(peerId: string): Promise<string | null> {
		const addr = await this.#endpoint.remoteAddr(EndpointId.fromString(peerId));
		if (!addr || (addr.directAddresses().length === 0 && !addr.relayUrl())) {
			return null;
		}
		return EndpointTicket.fromAddr(addr).toString();
	}

	/**
	 * Accepts connections until the endpoint closes, each handshake on its own so a slow one never
	 * holds up the next. Failed handshakes are dropped.
	 */
	async acceptLoop(onIncoming: BindOptions["onIncoming"]): Promise<void> {
		const incoming = await this.#endpoint.acceptNext();
		if (!incoming) {
			return;
		}
		accept(incoming, onIncoming).catch(() => undefined);
		// Not awaited, so no chain of pending promises builds up over the endpoint's life.
		this.acceptLoop(onIncoming).catch(() => undefined);
	}

	async close(): Promise<void> {
		if (!this.#endpoint.isClosed()) {
			await this.#endpoint.close();
		}
	}
}

/** Sync over iroh through the official Node binding, which runs under Bun. */
export const irohTransport = (
	options: IrohTransportOptions
): SyncTransport => ({
	async bind({ alpns, ephemeral, onIncoming, secretKey }) {
		const builder = Endpoint.builder();
		if (options.mode === "n0") {
			presetN0(builder);
		} else {
			presetMinimal(builder);
		}
		builder.secretKey(toWire(secretKey));
		builder.alpns(alpns.map(wireAlpn));
		if (options.bindAddr && !ephemeral) {
			builder.bindAddr(options.bindAddr);
		}
		const endpoint = new IrohEndpoint(await builder.bind(), options.mode);
		endpoint.acceptLoop(onIncoming).catch(() => undefined);
		return endpoint;
	},
	endpointId: (secretKey) =>
		SecretKey.fromBytes(toWire(secretKey)).public().toString(),
	ticketId: (ticket) =>
		EndpointTicket.fromString(ticket).endpointAddr().id().toString(),
});
