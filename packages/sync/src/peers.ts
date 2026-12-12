import { join } from "node:path";
import { z } from "zod";
import { JsonWriter, readJson } from "./files";
import {
	deviceNameSchema,
	endpointIdSchema,
	ticketSchema,
	timestampSchema,
} from "./schemas";

/** Activity is saved at most this often; it only feeds the "last seen" line. */
const LAST_SEEN_SAVE_MS = 30_000;

export const peerRoles = ["host", "joiner"] as const;
export type PeerRole = (typeof peerRoles)[number];

const peerSchema = z.object({
	/** The peer's endpoint id; its connections prove it. */
	id: endpointIdSchema,
	lastSeen: timestampSchema.nullable(),
	name: deviceNameSchema,
	pairedAt: timestampSchema,
	/** A host is a peer whose workspace this device joined; a joiner is a peer that joined this one. */
	role: z.enum(peerRoles),
	/** Last known addresses, so the peer can be dialed without discovery. */
	ticket: ticketSchema.optional(),
});
export type Peer = z.infer<typeof peerSchema>;

const fileSchema = z.object({
	peers: z.array(peerSchema),
	/** Ids removed here; their connections are closed with "unpaired" so they forget this device. */
	removed: z.array(endpointIdSchema).default([]),
	version: z.literal(1),
});

/** Paired devices in `.ground/sync/peers.json`. Only these ids may open a sync connection. */
export class PeerBook {
	readonly #path: string;
	readonly #writer: JsonWriter;
	readonly #peers = new Map<string, Peer>();
	readonly #removed = new Set<string>();
	#saveTimer: ReturnType<typeof setTimeout> | null = null;

	private constructor(path: string) {
		this.#path = path;
		this.#writer = new JsonWriter(path);
	}

	static async open(syncDir: string): Promise<PeerBook> {
		const book = new PeerBook(join(syncDir, "peers.json"));
		const file = await readJson(book.#path, fileSchema);
		for (const peer of file?.peers ?? []) {
			book.#peers.set(peer.id, peer);
		}
		for (const id of file?.removed ?? []) {
			book.#removed.add(id);
		}
		return book;
	}

	list(): Peer[] {
		return [...this.#peers.values()].sort((a, b) => a.pairedAt - b.pairedAt);
	}

	get(id: string): Peer | undefined {
		return this.#peers.get(id);
	}

	has(id: string): boolean {
		return this.#peers.has(id);
	}

	wasRemoved(id: string): boolean {
		return this.#removed.has(id);
	}

	async add(peer: Peer): Promise<void> {
		this.#peers.set(peer.id, peer);
		this.#removed.delete(peer.id);
		await this.flush();
	}

	/** With `revoke`, the id is remembered, so the device learns it was removed when it next connects. */
	async remove(id: string, revoke: boolean): Promise<boolean> {
		const removed = this.#peers.delete(id);
		if (revoke) {
			this.#removed.add(id);
		}
		if (removed || revoke) {
			await this.flush();
		}
		return removed;
	}

	/** Activity updates are frequent, so they are written at most every `LAST_SEEN_SAVE_MS`. */
	touch(
		id: string,
		changes: Partial<Pick<Peer, "lastSeen" | "ticket" | "name">>
	): void {
		const peer = this.#peers.get(id);
		if (!peer) {
			return;
		}
		this.#peers.set(id, { ...peer, ...changes });
		this.#saveTimer ??= setTimeout(() => {
			this.flush().catch(() => undefined);
		}, LAST_SEEN_SAVE_MS);
	}

	flush(): Promise<void> {
		if (this.#saveTimer) {
			clearTimeout(this.#saveTimer);
			this.#saveTimer = null;
		}
		return this.#writer.write({
			peers: this.list(),
			removed: [...this.#removed],
			version: 1,
		});
	}
}
