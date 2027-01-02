import { join } from "node:path";
import { CACHE_DIR } from "@ground/core/files/paths";
import { SyncEngine, type SyncStatus } from "./engine";
import { type FolderStatus, FolderWorkspace } from "./folder-workspace";
import { forgetIdentity, type KeyVault } from "./identity";
import type { SyncTransport } from "./transport";

/** How often the files are asked for news; the engine tells of its own. */
const LOOK_MS = 500;

export interface FolderSyncOptions {
	/** Start as a new device that is paired with none, as for a copy of a folder that syncs. */
	asNew?: boolean;
	keyDir?: string;
	/** The workspace folder. */
	root: string;
	/** `irohTransport({ mode: "n0" })` outside tests. */
	transport: SyncTransport;
	vault?: KeyVault;
}

export interface FolderSyncStatus extends SyncStatus {
	files: FolderStatus;
}

/** A folder of notes that syncs with its paired devices for as long as this runs. */
export class FolderSync {
	readonly engine: SyncEngine;
	readonly #workspace: FolderWorkspace;
	readonly #listeners = new Set<() => void>();
	readonly #looking: ReturnType<typeof setInterval>;
	#files: string;

	private constructor(workspace: FolderWorkspace, engine: SyncEngine) {
		this.#workspace = workspace;
		this.engine = engine;
		this.#files = JSON.stringify(workspace.status());
		engine.onChange(() => this.#tell());
		this.#looking = setInterval(() => this.#look(), LOOK_MS);
	}

	/** Throws `FolderBusyError` when another program syncs the folder already. */
	static async start({
		asNew = false,
		keyDir,
		root,
		transport,
		vault,
	}: FolderSyncOptions): Promise<FolderSync> {
		const syncDir = join(root, CACHE_DIR, "sync");
		const workspace = await FolderWorkspace.open({ root, syncDir });
		try {
			if (asNew) {
				await forgetIdentity(syncDir);
			}
			const engine = await SyncEngine.start({
				keyDir,
				syncDir,
				transport,
				vault,
				workspace,
			});
			return new FolderSync(workspace, engine);
		} catch (error) {
			await workspace.close();
			throw error;
		}
	}

	status(): FolderSyncStatus {
		return { ...this.engine.status(), files: this.#workspace.status() };
	}

	/** Called on every change of the devices, the pairing, or the files that wait or cannot sync. */
	onChange(listener: () => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** Takes in and writes every change now, instead of a moment later. */
	flush(): Promise<void> {
		return this.#workspace.flush();
	}

	async stop(): Promise<void> {
		clearInterval(this.#looking);
		this.#listeners.clear();
		await this.engine.stop();
		await this.#workspace.close();
	}

	#look(): void {
		const files = JSON.stringify(this.#workspace.status());
		if (files !== this.#files) {
			this.#files = files;
			this.#tell();
		}
	}

	#tell(): void {
		for (const listener of this.#listeners) {
			listener();
		}
	}
}
