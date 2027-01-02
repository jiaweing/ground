import { resolve } from "node:path";
import { FolderBusyError } from "@ground/sync/folder-state";
import { FolderSync } from "@ground/sync/folder-sync";
import type { SyncTransport } from "@ground/sync/transport";
import { PageError } from "./folder";
import { syncOverLines } from "./sync-lines";
import { pairInTerminal, syncInTerminal, unpair } from "./sync-terminal";

/** Loaded only for sync, as it is native code that the other commands do not need. */
const loadTransport = async (): Promise<SyncTransport> => {
	try {
		const { irohTransport } = await import("@ground/sync/iroh-transport");
		return irohTransport({ mode: "n0" });
	} catch (cause) {
		throw new PageError(
			`Sync does not work on this kind of computer yet (${process.platform} ${process.arch}). Every other command does.`,
			{ cause }
		);
	}
};

const open = async (root: string): Promise<FolderSync> => {
	const transport = await loadTransport();
	try {
		return await FolderSync.start({ root, transport });
	} catch (error) {
		if (error instanceof FolderBusyError) {
			throw new PageError(
				`${error.message}. Close it there first: Ground itself syncs the folder while it is open.`,
				{ cause: error }
			);
		}
		throw error instanceof Error
			? new PageError(error.message, { cause: error })
			: error;
	}
};

export interface SyncCommand {
	command: "pair" | "sync" | "unpair";
	/** For another program: JSON lines over stdin and stdout. */
	json: boolean;
	root: string;
	/** The code of the other device, or the name of the one to remove. */
	value: string | undefined;
}

/** Runs `ground sync`, `ground pair` or `ground unpair` until it is done or stopped. */
export const runSync = async ({
	command,
	json,
	root,
	value,
}: SyncCommand): Promise<void> => {
	const sync = await open(resolve(root)).catch((error: unknown) => {
		if (json && error instanceof Error) {
			const { message } = error;
			process.stdout.write(`${JSON.stringify({ message, type: "failed" })}\n`);
		}
		throw error;
	});
	const leave = async () => {
		await sync.stop();
		process.exit(0);
	};
	process.once("SIGINT", leave);
	process.once("SIGTERM", leave);
	try {
		if (json) {
			await syncOverLines(sync, process.stdin, process.stdout);
		} else if (command === "unpair") {
			await unpair(sync, value);
		} else {
			if (command === "pair") {
				await pairInTerminal(sync, value);
			}
			await syncInTerminal(sync, resolve(root));
		}
	} finally {
		await sync.stop();
	}
	// The network code keeps threads of its own.
	process.exit(0);
};
