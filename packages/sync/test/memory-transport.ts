import { blake3 } from "@noble/hashes/blake3.js";
import { concat, toHex, utf8 } from "../src/bytes";
import type {
	BindOptions,
	BiStream,
	CloseInfo,
	Link,
	LocalEndpoint,
	RecvStream,
	SendStream,
	SyncTransport,
} from "../src/transport";

const TICKET_PREFIX = "mem:";
const TICKET = /^mem:([0-9a-f]{64})$/;
const ID_CONTEXT = utf8("ground memory transport id");

/** Wakes everyone waiting on it; used by the pipes and queues below. */
class Signal {
	#waiters: (() => void)[] = [];

	wait(): Promise<void> {
		return new Promise((resolve) => this.#waiters.push(resolve));
	}

	notify(): void {
		const waiters = this.#waiters;
		this.#waiters = [];
		for (const wake of waiters) {
			wake();
		}
	}
}

/** Limits how much a reader may take; the network uses it to cut a connection part way. */
interface Meter {
	/** Bytes the reader may take now. */
	allow: () => number;
	spend: (bytes: number) => void;
}

/** One direction of a stream, with QUIC's read semantics. */
export class Pipe implements RecvStream {
	readonly #chunks: Uint8Array[] = [];
	readonly #signal = new Signal();
	// The flags are set in the constructor, so their type stays `boolean` rather than a literal.
	#ended: boolean;
	#error: Error | null = null;
	stopped: boolean;
	meter: Meter | null = null;

	constructor() {
		this.#ended = false;
		this.stopped = false;
	}

	push(bytes: Uint8Array): void {
		if (this.#error) {
			throw this.#error;
		}
		if (this.stopped) {
			throw new Error("The receiver stopped the stream");
		}
		this.#chunks.push(Uint8Array.from(bytes));
		this.#signal.notify();
	}

	end(): void {
		this.#ended = true;
		this.#signal.notify();
	}

	fail(error: Error): void {
		this.#error ??= error;
		this.#signal.notify();
	}

	async read(limit: number): Promise<Uint8Array | null> {
		for (;;) {
			if (this.#error) {
				throw this.#error;
			}
			const [first] = this.#chunks;
			const allowed = Math.min(limit, this.meter?.allow() ?? limit);
			if (first && allowed > 0) {
				const part = first.subarray(0, allowed);
				if (part.length === first.length) {
					this.#chunks.shift();
				} else {
					this.#chunks[0] = first.subarray(allowed);
				}
				this.meter?.spend(part.length);
				return part;
			}
			if (this.#ended && !first) {
				return null;
			}
			// biome-ignore lint/performance/noAwaitInLoops: sleeps until the other side writes, then looks again
			await this.#signal.wait();
		}
	}

	async readExact(size: number): Promise<Uint8Array | null> {
		const parts: Uint8Array[] = [];
		let received = 0;
		while (received < size) {
			// biome-ignore lint/performance/noAwaitInLoops: bytes are read in order
			const part = await this.read(size - received);
			if (!part) {
				if (received === 0) {
					return null;
				}
				throw new Error("The stream ended part way");
			}
			parts.push(part);
			received += part.length;
		}
		return concat(...parts);
	}

	stop(): void {
		this.stopped = true;
		this.#chunks.length = 0;
	}
}

class Queue<T> {
	readonly #items: T[] = [];
	readonly #signal = new Signal();
	#error: Error | null = null;

	push(item: T): void {
		this.#items.push(item);
		this.#signal.notify();
	}

	fail(error: Error): void {
		this.#error ??= error;
		this.#signal.notify();
	}

	async next(): Promise<T> {
		for (;;) {
			const item = this.#items.shift();
			if (item !== undefined) {
				return item;
			}
			if (this.#error) {
				throw this.#error;
			}
			// biome-ignore lint/performance/noAwaitInLoops: sleeps until the other side writes, then looks again
			await this.#signal.wait();
		}
	}
}

const sender = (pipe: Pipe, side: Side): SendStream => ({
	finish() {
		pipe.end();
		return Promise.resolve();
	},
	write(bytes) {
		side.assertOpen();
		pipe.push(bytes);
		return Promise.resolve();
	},
});

class Connection {
	readonly sides: [Side, Side];
	readonly pipes = new Set<Pipe>();
	readonly network: MemoryNetwork;
	closedBy: Side | "network" | null = null;
	code = 0;

	constructor(
		network: MemoryNetwork,
		dialer: MemoryEndpoint,
		acceptor: MemoryEndpoint
	) {
		this.network = network;
		const a = new Side(this, acceptor.id);
		const b = new Side(this, dialer.id);
		a.peer = b;
		b.peer = a;
		this.sides = [a, b];
	}

	pipe(): Pipe {
		const pipe = new Pipe();
		this.pipes.add(pipe);
		return pipe;
	}

	close(by: Side | "network", code: number): void {
		if (this.closedBy) {
			return;
		}
		this.closedBy = by;
		this.code = code;
		const error = new Error(`Connection closed (code ${code})`);
		for (const pipe of this.pipes) {
			pipe.fail(error);
		}
		for (const side of this.sides) {
			side.shutDown(error, {
				byPeer: by !== "network" && by !== side,
				code,
			});
		}
	}
}

class Side implements Link {
	readonly remoteId: string;
	readonly #conn: Connection;
	readonly #bis = new Queue<BiStream>();
	readonly #unis = new Queue<RecvStream>();
	readonly #closed: Promise<CloseInfo>;
	#resolveClosed: (info: CloseInfo) => void = () => undefined;
	peer: Side | null = null;

	constructor(conn: Connection, remoteId: string) {
		this.#conn = conn;
		this.remoteId = remoteId;
		this.#closed = new Promise((resolve) => {
			this.#resolveClosed = resolve;
		});
	}

	assertOpen(): void {
		if (this.#conn.closedBy) {
			throw new Error(`Connection closed (code ${this.#conn.code})`);
		}
	}

	openBi(): Promise<BiStream> {
		this.assertOpen();
		const outbound = this.#conn.pipe();
		const inbound = this.#conn.pipe();
		const peer = this.peer as Side;
		peer.#bis.push({ recv: outbound, send: sender(inbound, peer) });
		return Promise.resolve({ recv: inbound, send: sender(outbound, this) });
	}

	acceptBi(): Promise<BiStream> {
		return this.#bis.next();
	}

	openUni(): Promise<SendStream> {
		this.assertOpen();
		const pipe = this.#conn.pipe();
		pipe.meter = this.#conn.network.meter(this.#conn);
		const stream: UniStream = { bytes: 0, from: (this.peer as Side).remoteId };
		this.#conn.network.uniStreams.push(stream);
		(this.peer as Side).#unis.push(pipe);
		const send = sender(pipe, this);
		return Promise.resolve({
			finish: () => send.finish(),
			write: async (bytes) => {
				await send.write(bytes);
				stream.bytes += bytes.length;
			},
		});
	}

	acceptUni(): Promise<RecvStream> {
		return this.#unis.next();
	}

	close(code: number): void {
		this.#conn.close(this, code);
	}

	closed(): Promise<CloseInfo> {
		return this.#closed;
	}

	shutDown(error: Error, info: CloseInfo): void {
		this.#bis.fail(error);
		this.#unis.fail(error);
		this.#resolveClosed(info);
	}
}

class MemoryEndpoint implements LocalEndpoint {
	readonly id: string;
	readonly #network: MemoryNetwork;
	readonly #options: BindOptions;
	readonly connections = new Set<Connection>();
	/** Set in the constructor, so the type stays `boolean` rather than the literal `true`. */
	open: boolean;

	constructor(network: MemoryNetwork, id: string, options: BindOptions) {
		this.open = true;
		this.#network = network;
		this.id = id;
		this.#options = options;
	}

	ticket(): string {
		return `${TICKET_PREFIX}${this.id}`;
	}

	accepts(alpn: string): boolean {
		return this.open && this.#options.alpns.includes(alpn);
	}

	incoming(link: Link, alpn: string): void {
		this.#options.onIncoming(link, alpn);
	}

	async connect(
		peerId: string,
		ticket: string | undefined,
		alpn: string
	): Promise<Link> {
		await Promise.resolve();
		if (ticket && memoryTicketId(ticket) !== peerId) {
			throw new Error("The ticket belongs to a different device");
		}
		const target = this.#network.reach(this, peerId);
		if (!target?.accepts(alpn)) {
			throw new Error("Could not connect");
		}
		const conn = new Connection(this.#network, this, target);
		this.connections.add(conn);
		target.connections.add(conn);
		const [dialerSide, acceptorSide] = conn.sides;
		queueMicrotask(() => target.incoming(acceptorSide, alpn));
		return dialerSide;
	}

	remoteTicket(peerId: string): Promise<string | null> {
		return Promise.resolve(
			this.#network.isBound(peerId) ? `${TICKET_PREFIX}${peerId}` : null
		);
	}

	online(): Promise<boolean> {
		return Promise.resolve(true);
	}

	relayUrl(): string | null {
		return null;
	}

	close(): Promise<void> {
		if (this.open) {
			this.open = false;
			for (const conn of this.connections) {
				const own = conn.sides.find((side) => side.remoteId !== this.id);
				conn.close(own ?? "network", 0);
			}
			this.#network.unbind(this);
		}
		return Promise.resolve();
	}
}

const memoryTicketId = (ticket: string): string => {
	const match = TICKET.exec(ticket);
	if (!match?.[1]) {
		throw new Error("Not a memory ticket");
	}
	return match[1];
};

/** A unidirectional stream as the network saw it: who opened it and what it sent. */
export interface UniStream {
	bytes: number;
	from: string;
}

/**
 * An in-process network for tests: endpoints dial each other by id, connections carry streams
 * with QUIC's semantics, and a test can drop connections or make a device unreachable.
 */
export class MemoryNetwork {
	readonly #endpoints = new Map<string, MemoryEndpoint>();
	readonly #unreachable = new Set<string>();
	/** Bytes receivers may still read from unidirectional streams before the cut. */
	#uniBudget = Number.POSITIVE_INFINITY;
	/** Every unidirectional stream opened, in order. */
	readonly uniStreams: UniStream[] = [];

	readonly transport: SyncTransport = {
		bind: (options) => {
			const id = this.transport.endpointId(options.secretKey);
			if (this.#endpoints.has(id)) {
				return Promise.reject(new Error("This endpoint id is already bound"));
			}
			const endpoint = new MemoryEndpoint(this, id, options);
			this.#endpoints.set(id, endpoint);
			return Promise.resolve(endpoint);
		},
		endpointId: (secretKey) =>
			toHex(blake3(secretKey, { context: ID_CONTEXT })),
		ticketId: memoryTicketId,
	};

	reach(from: MemoryEndpoint, peerId: string): MemoryEndpoint | null {
		if (this.#unreachable.has(from.id) || this.#unreachable.has(peerId)) {
			return null;
		}
		return this.#endpoints.get(peerId) ?? null;
	}

	isBound(id: string): boolean {
		return this.#endpoints.has(id);
	}

	unbind(endpoint: MemoryEndpoint): void {
		if (this.#endpoints.get(endpoint.id) === endpoint) {
			this.#endpoints.delete(endpoint.id);
		}
	}

	/** Cuts every connection of `id`, as a lost network would; neither side closed it. */
	drop(id: string): void {
		const endpoint = this.#endpoints.get(id);
		for (const conn of endpoint?.connections ?? []) {
			conn.close("network", 0);
		}
	}

	/** While false, nobody can dial `id` and `id` cannot dial anyone. */
	setReachable(id: string, reachable: boolean): void {
		if (reachable) {
			this.#unreachable.delete(id);
		} else {
			this.#unreachable.add(id);
			this.drop(id);
		}
	}

	/**
	 * Lets receivers read `bytes` more from unidirectional streams, then drops the connection that
	 * reaches the limit, as a lost network would part way through a transfer. Applies once.
	 */
	cutUniStreamsAfter(bytes: number): void {
		this.#uniBudget = bytes;
	}

	meter(conn: Connection): Meter {
		return {
			allow: () => this.#uniBudget,
			spend: (bytes) => {
				this.#uniBudget -= bytes;
				if (this.#uniBudget === 0) {
					this.#uniBudget = Number.POSITIVE_INFINITY;
					queueMicrotask(() => conn.close("network", 0));
				}
			},
		};
	}

	/** Open connections of `id`. */
	connectionCount(id: string): number {
		const endpoint = this.#endpoints.get(id);
		return [...(endpoint?.connections ?? [])].filter((conn) => !conn.closedBy)
			.length;
	}
}
