import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import type { FolderSync } from "@ground/sync/folder-sync";
import { z } from "zod";

const requestSchema = z.discriminatedUnion("do", [
	z.object({ do: z.literal("cancel") }),
	z.object({ do: z.literal("confirm") }),
	z.object({ code: z.string().max(4096), do: z.literal("enter-code") }),
	z.object({ do: z.literal("look") }),
	z.object({ do: z.literal("remove"), id: z.string() }),
	z.object({ do: z.literal("rename"), name: z.string() }),
	z.object({ do: z.literal("show-code") }),
]);

/** What another program can ask for, one JSON object per line. */
export type SyncRequest = z.infer<typeof requestSchema>;

const answer = (sync: FolderSync, request: SyncRequest): Promise<unknown> => {
	const { engine } = sync;
	switch (request.do) {
		case "cancel":
			return engine.cancelPairing();
		case "confirm":
			return engine.confirmPairing();
		case "enter-code":
			return engine.joinPairing(request.code);
		case "look":
			return sync.flush();
		case "remove":
			return engine.removeDevice(request.id);
		case "rename":
			return engine.setDeviceName(request.name);
		default:
			return engine.startPairing();
	}
};

/**
 * Sync for another program, such as the desktop app: a line with the whole status on every change,
 * and a request per line back. It ends when the other program closes its side, so sync never
 * outlives the app that started it.
 */
export const syncOverLines = (
	sync: FolderSync,
	input: Readable,
	output: Writable
): Promise<void> => {
	let last = "";
	const tell = () => {
		const line = JSON.stringify({ status: sync.status(), type: "status" });
		if (line !== last) {
			last = line;
			output.write(`${line}\n`);
		}
	};
	const problem = (error: unknown) => {
		const message = error instanceof Error ? error.message : String(error);
		output.write(`${JSON.stringify({ message, type: "problem" })}\n`);
	};
	const stop = sync.onChange(tell);
	tell();
	return new Promise((resolve) => {
		const lines = createInterface({ input });
		lines.on("line", (line) => {
			if (line.trim() === "") {
				return;
			}
			try {
				answer(sync, requestSchema.parse(JSON.parse(line)))
					.then(tell)
					.catch(problem);
			} catch (error) {
				problem(error);
			}
		});
		lines.once("close", () => {
			stop();
			resolve();
		});
	});
};
