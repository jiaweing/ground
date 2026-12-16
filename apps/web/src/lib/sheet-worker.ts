/// <reference lib="webworker" />
import { readSheets } from "@/lib/read-sheets";
import type { Sheet } from "@/lib/sheets";

/** Reads one spreadsheet off the main thread. */
export interface SheetRequest {
	bytes: ArrayBuffer;
	name: string;
}

/** Null when the file could not be read. */
export type SheetReply = Sheet[] | null;

const scope = self as unknown as DedicatedWorkerGlobalScope;

const reply = ({ bytes, name }: SheetRequest): SheetReply => {
	try {
		return readSheets(name, new Uint8Array(bytes));
	} catch {
		return null;
	}
};

scope.onmessage = ({ data }: MessageEvent<SheetRequest>) => {
	scope.postMessage(reply(data));
};
