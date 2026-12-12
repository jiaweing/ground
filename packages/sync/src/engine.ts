import { Alarm, withTimeout } from "./async";
import {
	CloseCode,
	DEFAULT_TIMING,
	RELAY_WAIT_MS,
	SYNC_ALPN,
	type SyncTiming,
} from "./constants";
import {
	type Identity,
	type KeyVault,
	loadIdentity,
	saveState,
} from "./identity";
import { Pairing, type PairingView } from "./pairing";
import { type Peer, PeerBook, type PeerRole } from "./peers";
import { deviceNameSchema } from "./schemas";
import { PeerSession } from "./session";
import { SyncStore, type SyncWorkspace } from "./store";
import type { Link, LocalEndpoint, SyncTransport } from "./transport";

/** Backoff is randomised by this much either way, so two devices do not redial in lockstep. */
const JITTER = 0.25;

export interface SyncEngineOptions {
	/**
	 * Where the device key goes when there is no keychain. The app's data folder by default
	 * (`defaultKeyDir`), outside the workspace; tests pass their own.
	 */
	keyDir?: string;
	/**
	 * Usually `<workspace>/.ground/sync`, with a `.gitignore` of `*`. It holds the device state,
	 * paired devices, tombstones and partly received assets, never the device key.
	 */
	syncDir: string;
	timing?: Partial<SyncTiming>;
	/** `irohTransport({ mode: "n0" })` in the app. */
	transport: SyncTransport;
	vault?: KeyVault;
	/** Core's workspace store. */
	workspace: SyncWorkspace;
}

export interface DeviceStatus {
	id: string;
	lastSeen: number | null;
	name: string;
	online: boolean;
	pairedAt: number;
	role: PeerRole;
}

export interface SyncStatus {
	deviceId: string;
	deviceName: string;
	devices: DeviceStatus[];
	pairing: PairingView;
	/** Home relay, or null without one (local mode, offline, or still connecting). */
	relay: string | null;
}

interface Running {
	done: Promise<void>;
	session: PeerSession;
}

/**
 * Sync for one workspace: the device's endpoint, pairing, and a session per online paired
 * device. Only paired devices get a session: the endpoint serves the sync protocol alone, and a
 * connection from any other device is closed before a byte of it is read.
 */
export class SyncEngine {
	readonly #options: SyncEngineOptions;
	readonly #timing: SyncTiming;
	readonly #identity: Identity;
	readonly #peers: PeerBook;
	readonly #store: SyncStore;
	readonly #pairing: Pairing;
	readonly #sessions = new Map<string, Running>();
	readonly #dialing = new Map<string, Alarm>();
	readonly #listeners = new Set<() => void>();
	#endpoint: LocalEndpoint | null = null;
	#unsubscribe: (() => void) | null = null;
	#relay: string | null = null;
	/** Set in the constructor, so the type stays `boolean` rather than the literal `false`. */
	#stopped: boolean;

	private constructor(
		options: SyncEngineOptions,
		identity: Identity,
		peers: PeerBook,
		store: SyncStore
	) {
		this.#options = options;
		this.#stopped = false;
		this.#store = store;
		this.#timing = { ...DEFAULT_TIMING, ...options.timing };
		this.#identity = identity;
		this.#peers = peers;
		this.#pairing = new Pairing({
			deviceName: () => this.#identity.state.deviceName,
			endpoint: () => this.#bound(),
			onChange: () => this.#emit(),
			onPaired: (peer) => this.#addPeer(peer),
			timing: this.#timing,
			transport: options.transport,
		});
	}

	static async start(options: SyncEngineOptions): Promise<SyncEngine> {
		const identity = await loadIdentity(
			options.syncDir,
			options.vault,
			options.keyDir
		);
		const peers = await PeerBook.open(options.syncDir);
		const store = await SyncStore.open(options.workspace, options.syncDir);
		const engine = new SyncEngine(options, identity, peers, store);
		const secretKey = identity.key.bytes();
		let endpoint: LocalEndpoint;
		try {
			endpoint = await options.transport.bind({
				alpns: [SYNC_ALPN],
				onIncoming: (link, alpn) => engine.#onIncoming(link, alpn),
				secretKey,
			});
		} catch (error) {
			store.close();
			throw error;
		} finally {
			secretKey.fill(0);
		}
		engine.#attach(endpoint);
		return engine;
	}

	get deviceId(): string {
		return this.#bound().id;
	}

	status(): SyncStatus {
		return {
			deviceId: this.deviceId,
			deviceName: this.#identity.state.deviceName,
			devices: this.#peers.list().map((peer) => ({
				id: peer.id,
				lastSeen: peer.lastSeen,
				name: peer.name,
				online: this.isOnline(peer.id),
				pairedAt: peer.pairedAt,
				role: peer.role,
			})),
			pairing: this.#pairing.view(),
			relay: this.#relay,
		};
	}

	isOnline(peerId: string): boolean {
		const running = this.#sessions.get(peerId);
		return Boolean(running && !running.session.closed);
	}

	/** Called on every change of devices, online state or pairing. */
	onChange(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	async setDeviceName(name: string): Promise<void> {
		this.#identity.state = {
			...this.#identity.state,
			deviceName: deviceNameSchema.parse(name),
		};
		await saveState(this.#options.syncDir, this.#identity.state);
		this.#emit();
	}

	startPairing(): Promise<PairingView> {
		return this.#pairing.start();
	}

	/** A typed code or a scanned QR payload. */
	joinPairing(input: string): Promise<PairingView> {
		return this.#pairing.join(input);
	}

	confirmPairing(): Promise<PairingView> {
		return this.#pairing.confirm();
	}

	cancelPairing(): Promise<PairingView> {
		return this.#pairing.cancel();
	}

	/** Forgets a device. It is told now when online, or when it next connects, so it forgets this one too. */
	async removeDevice(peerId: string): Promise<boolean> {
		const removed = await this.#peers.remove(peerId, true);
		this.#dialing.get(peerId)?.wake();
		const running = this.#sessions.get(peerId);
		if (running) {
			await running.session.unpair();
		}
		this.#emit();
		return removed;
	}

	async stop(): Promise<void> {
		if (this.#stopped) {
			return;
		}
		this.#stopped = true;
		this.#unsubscribe?.();
		this.#store.close();
		this.#pairing.close();
		for (const alarm of this.#dialing.values()) {
			alarm.wake();
		}
		for (const { session } of this.#sessions.values()) {
			session.close(CloseCode.shutdown, "device going offline");
		}
		await this.#peers.flush();
		await this.#endpoint?.close();
	}

	#bound(): LocalEndpoint {
		if (!this.#endpoint) {
			throw new Error("Sync has not started");
		}
		return this.#endpoint;
	}

	/** Serves on the bound endpoint: live events out, relay status, a dial per paired device. */
	#attach(endpoint: LocalEndpoint): void {
		this.#endpoint = endpoint;
		this.#unsubscribe = this.#store.subscribe((event) => {
			for (const { session } of this.#sessions.values()) {
				session.sendLive(event);
			}
		});
		endpoint
			.online(RELAY_WAIT_MS)
			.then((online) => {
				this.#relay = online ? endpoint.relayUrl() : null;
				this.#emit();
			})
			.catch(() => undefined);
		for (const peer of this.#peers.list()) {
			this.#dial(peer.id);
		}
	}

	#emit(): void {
		for (const listener of this.#listeners) {
			listener();
		}
	}

	async #addPeer(peer: Peer): Promise<void> {
		await this.#peers.add(peer);
		this.#emit();
		this.#dial(peer.id);
	}

	/** The peer removed this device: forget it too and stop dialing it. */
	#forget(peerId: string): void {
		this.#peers.remove(peerId, false).catch(() => undefined);
		this.#dialing.get(peerId)?.wake();
		this.#emit();
	}

	#onIncoming(link: Link, alpn: string): void {
		const peerId = link.remoteId;
		if (this.#stopped) {
			link.close(CloseCode.shutdown, "device going offline");
		} else if (alpn !== SYNC_ALPN) {
			link.close(CloseCode.protocol, "unknown protocol");
		} else if (this.#peers.wasRemoved(peerId)) {
			link.close(CloseCode.unpaired, "unpaired");
		} else if (this.#peers.has(peerId)) {
			this.#run(link, false).catch(() => undefined);
		} else {
			link.close(CloseCode.notPaired, "not paired");
		}
	}

	/** Starts a session unless a preferred one is already running; resolves when it ends. */
	#run(link: Link, dialed: boolean): Promise<void> {
		const peerId = link.remoteId;
		const selfId = this.#bound().id;
		const session = new PeerSession(link, selfId, dialed, {
			deviceName: () => this.#identity.state.deviceName,
			onActivity: (name) =>
				this.#peers.touch(
					peerId,
					name ? { lastSeen: Date.now(), name } : { lastSeen: Date.now() }
				),
			onUnpaired: () => this.#forget(peerId),
			peerRole: () => this.#peers.get(peerId)?.role,
			store: this.#store,
			timing: this.#timing,
		});
		const existing = this.#sessions.get(peerId);
		if (existing && !existing.session.closed) {
			const preferred = selfId < peerId ? selfId : peerId;
			const keepNew =
				existing.session.dialerId === session.dialerId ||
				session.dialerId === preferred;
			(keepNew ? existing.session : session).close(
				CloseCode.duplicate,
				"duplicate connection"
			);
			if (!keepNew) {
				return existing.done;
			}
		}
		const done = this.#runSession(link, session);
		this.#sessions.set(peerId, { done, session });
		this.#emit();
		this.#bound()
			.remoteTicket(peerId)
			.then((ticket) => {
				if (ticket) {
					this.#peers.touch(peerId, { ticket });
				}
			})
			.catch(() => undefined);
		return done;
	}

	async #runSession(link: Link, session: PeerSession): Promise<void> {
		const { peerId } = session;
		await session.run();
		if (this.#sessions.get(peerId)?.session === session) {
			this.#sessions.delete(peerId);
			this.#emit();
		}
		const info = await withTimeout(
			link.closed(),
			this.#timing.handshakeMs,
			"close"
		).catch(() => null);
		// Only the device itself can send this close: it removed this one.
		if (
			info?.byPeer &&
			info.code === CloseCode.unpaired &&
			this.#peers.has(peerId)
		) {
			this.#forget(peerId);
		}
	}

	/** Keeps one dial loop per paired device, with backoff, until it is removed or sync stops. */
	#dial(peerId: string): void {
		if (this.#dialing.has(peerId) || this.#stopped) {
			return;
		}
		const alarm = new Alarm();
		this.#dialing.set(peerId, alarm);
		this.#dialLoop(peerId, alarm)
			.catch(() => undefined)
			.finally(() => this.#dialing.delete(peerId));
	}

	async #dialLoop(peerId: string, alarm: Alarm): Promise<void> {
		const { reconnectMaxMs, reconnectMinMs, stableSessionMs, handshakeMs } =
			this.#timing;
		let delay = reconnectMinMs;
		const wanted = () => !this.#stopped && this.#peers.has(peerId);
		while (wanted()) {
			const existing = this.#sessions.get(peerId);
			if (existing) {
				// biome-ignore lint/performance/noAwaitInLoops: one dial at a time per device, retried with a backoff
				await existing.done;
				continue;
			}
			const started = Date.now();
			try {
				const link = await withTimeout(
					this.#bound().connect(
						peerId,
						this.#peers.get(peerId)?.ticket,
						SYNC_ALPN
					),
					handshakeMs,
					"Could not reach the device",
					(late) => late.close(CloseCode.normal, "gave up")
				);
				await this.#run(link, true);
			} catch {
				// Unreachable: retry after the backoff.
			}
			if (Date.now() - started > stableSessionMs) {
				delay = reconnectMinMs;
			}
			if (!wanted() || this.#sessions.has(peerId)) {
				continue;
			}
			const jitter = 1 - JITTER + Math.random() * 2 * JITTER;
			await alarm.sleep(delay * jitter);
			delay = Math.min(delay * 2, reconnectMaxMs);
		}
	}
}
