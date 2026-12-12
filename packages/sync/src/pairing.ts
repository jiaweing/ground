import { withTimeout } from "./async";
import {
	CloseCode,
	MAX_PAIRING_HANDSHAKES,
	MAX_WRONG_PAIRING_ATTEMPTS,
	PAIR_ALPN,
	type SyncTiming,
} from "./constants";
import type { PairRejectReason } from "./messages";
import {
	derivePairingKeys,
	newPairingCode,
	type PairingKeys,
	pairingQrPayload,
	parsePairingInput,
} from "./pairing-code";
import {
	expectMessage,
	failureOf,
	type HandshakeContext,
	hostHandshake,
	joinHandshake,
	type PairingChannel,
	type PairingFailure,
	refuse,
} from "./pairing-handshake";
import type { Peer, PeerRole } from "./peers";
import type { Link, LocalEndpoint, SyncTransport } from "./transport";

export type PairingView =
	| { state: "idle" }
	| { state: "starting" }
	/** Show `code` to type and `qr` (render it with `renderPairingQr`) to scan. */
	| { state: "code"; code: string; qr: string; expiresAt: number }
	| { state: "connecting" }
	| {
			state: "confirm";
			peerId: string;
			peerName: string;
			/** Both screens show it; the users check they match before confirming. */
			number: string;
			confirmedHere: boolean;
			confirmedThere: boolean;
			expiresAt: number;
	  }
	| { state: "paired"; peerId: string; peerName: string }
	| { state: "failed"; reason: PairingFailure };

export interface PairingDeps {
	deviceName: () => string;
	/** This device's sync endpoint. */
	endpoint: () => LocalEndpoint;
	onChange: (view: PairingView) => void;
	onPaired: (peer: Peer) => Promise<void>;
	timing: SyncTiming;
	transport: SyncTransport;
}

/** The short-lived endpoint a code names; it serves the pairing protocol and nothing else. */
interface Hosting {
	endpoint: LocalEndpoint | null;
	keys: PairingKeys;
	/** Connections still open on the endpoint: handshakes and the confirmation that follows. */
	links: number;
	rendezvousId: string;
	retired: boolean;
	wrongCodes: number;
}

interface Active {
	channel: PairingChannel;
	/** Resolves when the peer has ended its side of the stream. */
	ended: Promise<void>;
	/** What the peer is to this device once paired. */
	peerRole: PeerRole;
}

/**
 * One pairing at a time. The host shows a one-time code; the joiner types or scans it. Both
 * devices then show the same six digits, and the pairing completes only when both users confirm.
 * The code expires, takes a bounded number of wrong proofs, and is spent by the first joiner who
 * proves it.
 */
export class Pairing {
	readonly #deps: PairingDeps;
	#view: PairingView = { state: "idle" };
	/** Bumped by every reset, so work from an abandoned pairing cannot touch the current one. */
	#generation = 0;
	#hosting: Hosting | null = null;
	#active: Active | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(deps: PairingDeps) {
		this.#deps = deps;
	}

	view(): PairingView {
		return this.#view;
	}

	/** Opens a code on a fresh pairing endpoint. */
	async start(): Promise<PairingView> {
		this.#reset();
		const generation = this.#generation;
		const { timing, transport } = this.#deps;
		const code = newPairingCode();
		const keys = derivePairingKeys(code);
		const hosting: Hosting = {
			endpoint: null,
			keys,
			links: 0,
			rendezvousId: transport.endpointId(keys.rendezvousSecret),
			retired: false,
			wrongCodes: 0,
		};
		this.#hosting = hosting;
		this.#set({ state: "starting" });
		let ticket: string;
		try {
			const endpoint = await transport.bind({
				alpns: [PAIR_ALPN],
				ephemeral: true,
				onIncoming: (link, alpn) => this.#onIncoming(hosting, link, alpn),
				secretKey: keys.rendezvousSecret,
			});
			hosting.endpoint = endpoint;
			if (generation === this.#generation) {
				await endpoint.online(timing.handshakeMs);
			}
			ticket = endpoint.ticket();
		} catch {
			if (generation === this.#generation) {
				this.#fail("unreachable");
			}
			this.#retire(hosting);
			return this.#view;
		}
		if (generation !== this.#generation) {
			this.#retire(hosting);
			return this.#view;
		}
		this.#arm(timing.codeTtlMs, "expired");
		this.#set({
			code,
			expiresAt: Date.now() + timing.codeTtlMs,
			qr: pairingQrPayload(code, ticket),
			state: "code",
		});
		return this.#view;
	}

	/** Pairs with the device showing `input`, a typed code or a scanned QR payload. */
	async join(input: string): Promise<PairingView> {
		const shown = this.#view;
		this.#reset();
		let parsed: ReturnType<typeof parsePairingInput>;
		try {
			parsed = parsePairingInput(input);
		} catch {
			this.#fail("wrong-code");
			return this.#view;
		}
		if (shown.state === "code" && shown.code === parsed.code) {
			this.#fail("self");
			return this.#view;
		}
		const generation = this.#generation;
		this.#set({ state: "connecting" });
		try {
			const channel = await joinHandshake(
				this.#deps.endpoint(),
				parsed,
				this.#context()
			);
			if (generation === this.#generation) {
				this.#confirmStage(channel, "host");
			} else {
				channel.link.close(CloseCode.normal, "pairing ended");
			}
		} catch (error) {
			if (generation === this.#generation) {
				this.#fail(failureOf(error));
			}
		}
		return this.#view;
	}

	/** The user checked the number; pairing completes once the other user has too. */
	async confirm(): Promise<PairingView> {
		const view = this.#view;
		const active = this.#active;
		if (view.state !== "confirm" || !active || view.confirmedHere) {
			return view;
		}
		this.#set({ ...view, confirmedHere: true });
		try {
			await active.channel.writer.send({ type: "pair-confirm" });
		} catch {
			this.#failActive(active, "lost");
			return this.#view;
		}
		await this.#maybeFinish(active);
		return this.#view;
	}

	/** Ends any pairing in progress and tells the other device. */
	async cancel(): Promise<PairingView> {
		const told = this.#detach();
		this.#reset();
		this.#set({ state: "idle" });
		await this.#tell(told, "cancelled");
		return this.#view;
	}

	/** Stops everything; for shutdown. */
	close(): void {
		this.#reset();
	}

	#context(): HandshakeContext {
		const endpoint = this.#deps.endpoint();
		return {
			deviceId: endpoint.id,
			deviceName: this.#deps.deviceName(),
			stepMs: this.#deps.timing.handshakeMs,
			ticket: endpoint.ticket(),
			transport: this.#deps.transport,
		};
	}

	#onIncoming(hosting: Hosting, link: Link, alpn: string): void {
		const open =
			this.#hosting === hosting &&
			this.#view.state === "code" &&
			alpn === PAIR_ALPN &&
			hosting.links < MAX_PAIRING_HANDSHAKES;
		if (!open) {
			link.close(CloseCode.busy, "not accepting pairing");
			return;
		}
		hosting.links += 1;
		const generation = this.#generation;
		let claimed = false;
		hostHandshake(link, hosting.keys, hosting.rendezvousId, this.#context(), {
			claim: () => {
				claimed =
					generation === this.#generation && this.#view.state === "code";
				if (claimed) {
					this.#disarm();
					this.#set({ state: "connecting" });
				}
				return claimed;
			},
			wrongCode: () => {
				hosting.wrongCodes += 1;
				if (
					hosting.wrongCodes >= MAX_WRONG_PAIRING_ATTEMPTS &&
					generation === this.#generation
				) {
					this.#fail("too-many-attempts");
				}
			},
		})
			.then((channel) => {
				if (generation === this.#generation) {
					this.#confirmStage(channel, "joiner");
				} else {
					channel.link.close(CloseCode.normal, "pairing ended");
				}
				return channel.link.closed();
			})
			.catch((error: unknown) => {
				if (claimed && generation === this.#generation) {
					this.#fail(failureOf(error));
				}
			})
			.finally(() => {
				hosting.links -= 1;
				if (hosting.retired) {
					this.#retire(hosting);
				}
			});
	}

	#confirmStage(channel: PairingChannel, peerRole: PeerRole): void {
		const { confirmTtlMs } = this.#deps.timing;
		let markEnded: () => void = () => undefined;
		const ended = new Promise<void>((resolve) => {
			markEnded = resolve;
		});
		const active: Active = { channel, ended, peerRole };
		this.#active = active;
		this.#arm(confirmTtlMs, "expired");
		this.#set({
			confirmedHere: false,
			confirmedThere: false,
			expiresAt: Date.now() + confirmTtlMs,
			number: channel.number,
			peerId: channel.peerId,
			peerName: channel.peerName,
			state: "confirm",
		});
		this.#readConfirm(active).finally(markEnded);
	}

	/** The peer may now send exactly one confirmation and then end its stream; anything else ends the pairing. */
	async #readConfirm(active: Active): Promise<void> {
		const { reader } = active.channel;
		const { confirmTtlMs, handshakeMs } = this.#deps.timing;
		try {
			// Longer than the confirmation timer, so running out of time reads as "expired".
			await expectMessage(reader, "pair-confirm", confirmTtlMs + handshakeMs);
		} catch (error) {
			this.#failActive(active, failureOf(error));
			return;
		}
		const view = this.#view;
		if (this.#active === active && view.state === "confirm") {
			this.#set({ ...view, confirmedThere: true });
			this.#maybeFinish(active).catch(() => undefined);
		}
		const extra = await reader.next().catch(() => null);
		if (extra) {
			this.#failActive(
				active,
				extra.type === "pair-reject" ? extra.reason : "protocol"
			);
		}
	}

	async #maybeFinish(active: Active): Promise<void> {
		const view = this.#view;
		if (
			this.#active !== active ||
			view.state !== "confirm" ||
			!view.confirmedHere ||
			!view.confirmedThere
		) {
			return;
		}
		this.#disarm();
		this.#active = null;
		const { channel, peerRole } = active;
		const now = Date.now();
		try {
			await this.#deps.onPaired({
				id: channel.peerId,
				lastSeen: now,
				name: channel.peerName,
				pairedAt: now,
				role: peerRole,
				ticket: channel.peerTicket,
			});
		} catch {
			channel.link.close(CloseCode.normal, "pairing ended");
			this.#fail("save-failed");
			return;
		}
		this.#set({
			peerId: channel.peerId,
			peerName: channel.peerName,
			state: "paired",
		});
		const hosting = this.#hosting;
		this.#hosting = null;
		if (hosting) {
			this.#retire(hosting);
		}
		// Both sides end their stream, so each knows the other read everything, then hang up.
		await channel.writer.finish().catch(() => undefined);
		await withTimeout(
			active.ended,
			this.#deps.timing.handshakeMs,
			"linger"
		).catch(() => undefined);
		channel.link.close(CloseCode.normal, "paired");
	}

	#failActive(active: Active, reason: PairingFailure): void {
		if (this.#active === active) {
			this.#fail(reason);
		}
	}

	#arm(ms: number, reason: PairingFailure): void {
		this.#disarm();
		this.#timer = setTimeout(() => {
			const told = this.#detach();
			this.#fail(reason);
			this.#tell(told, toReject(reason)).catch(() => undefined);
		}, ms);
	}

	#disarm(): void {
		if (this.#timer) {
			clearTimeout(this.#timer);
			this.#timer = null;
		}
	}

	/** Takes the active channel out of the reset, so the peer can be told why before it closes. */
	#detach(): Active | null {
		const active = this.#active;
		this.#active = null;
		return active;
	}

	async #tell(active: Active | null, reason: PairRejectReason): Promise<void> {
		if (active) {
			await refuse(active.channel.link, active.channel.writer, reason);
		}
	}

	#fail(reason: PairingFailure): void {
		this.#reset();
		this.#set({ reason, state: "failed" });
	}

	#reset(): void {
		this.#generation += 1;
		this.#disarm();
		const active = this.#detach();
		active?.channel.link.close(CloseCode.normal, "pairing ended");
		const hosting = this.#hosting;
		this.#hosting = null;
		if (hosting) {
			this.#retire(hosting);
		}
	}

	/** Closes a pairing endpoint once nothing on it is still telling a peer why it ended. */
	#retire(hosting: Hosting): void {
		hosting.retired = true;
		if (hosting.links === 0 && hosting.endpoint) {
			const { endpoint } = hosting;
			hosting.endpoint = null;
			endpoint.close().catch(() => undefined);
		}
	}

	#set(view: PairingView): void {
		this.#view = view;
		this.#deps.onChange(view);
	}
}

const toReject = (reason: PairingFailure): PairRejectReason =>
	reason === "expired" ? "expired" : "cancelled";
