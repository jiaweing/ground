import { join } from "node:path";
import { z } from "zod";
import { JsonWriter, readJson } from "./files";
import { type Tombstone, tombstoneSchema } from "./messages";

const fileSchema = z.object({
	tombstones: z.array(tombstoneSchema),
	version: z.literal(1),
});

/**
 * Pages deleted for good, in `.ground/sync/tombstones.json`. Core forgets a page once it is
 * deleted, so sync remembers the id: a peer that still has the page is told to delete it, and an
 * update for it from a peer that has not heard yet cannot bring it back.
 */
export class TombstoneBook {
	readonly #entries = new Map<string, number>();
	readonly #writer: JsonWriter;

	private constructor(path: string) {
		this.#writer = new JsonWriter(path);
	}

	static async open(syncDir: string): Promise<TombstoneBook> {
		const path = join(syncDir, "tombstones.json");
		const book = new TombstoneBook(path);
		const file = await readJson(path, fileSchema);
		for (const { docId, deletedAt } of file?.tombstones ?? []) {
			book.#entries.set(docId, deletedAt);
		}
		return book;
	}

	has(docId: string): boolean {
		return this.#entries.has(docId);
	}

	list(): Tombstone[] {
		return [...this.#entries].map(([docId, deletedAt]) => ({
			deletedAt,
			docId,
		}));
	}

	/** Takes effect at once; the promise settles when it is on disk. */
	add(tombstone: Tombstone): Promise<void> {
		this.#entries.set(tombstone.docId, tombstone.deletedAt);
		return this.#writer.write({ tombstones: this.list(), version: 1 });
	}
}
