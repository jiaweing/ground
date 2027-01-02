import type { PanelAction } from "@ground/plugin-api/api";
import type { Permissions } from "@ground/plugin-api/permissions";
import { z } from "zod";
import { type Lent, runCall } from "@/lib/plugins/calls";
import { runnerDocument, SANDBOX, workerSource } from "@/lib/plugins/frame";
import type { PluginPackage } from "@/lib/plugins/package-files";

/**
 * Runs one plugin: a sandboxed frame nobody sees, the worker in it and the one
 * port both sides talk over. Whatever comes through that port is read as if it
 * came from an attacker.
 */

const TICK_MS = 5000;
/** Ticks without an answer before a plugin is stopped: it is in a loop. */
const MISSED_TICKS = 3;
const SECOND_MS = 1000;
const MESSAGES_A_SECOND = 500;
const CALLS_AT_ONCE = 64;
/** How long its messages may keep the window busy in the time of a tick. */
const BUSY_MS = 2500;

const message = z.discriminatedUnion("type", [
	z.object({
		args: z.unknown(),
		id: z.number(),
		method: z.string().max(50),
		type: z.literal("call"),
	}),
	z.object({ type: z.literal("pong") }),
	z.object({ message: z.string().max(500), type: z.literal("problem") }),
]);

export type ToPlugin =
	| { action: PanelAction; panel: string; type: "action" }
	| { command: string; type: "run" }
	| { name: string; type: "event"; value: unknown }
	| { panel: string; type: "show" }
	| { type: "hide" };

export interface Running {
	send: (to: ToPlugin) => void;
	stop: () => void;
}

export interface Start {
	lent: Lent;
	/** Something in the plugin went wrong. It may still be running. */
	onProblem: (text: string) => void;
	/** It was stopped for what it did. */
	onStopped: (reason: string) => void;
	pack: PluginPackage;
	permissions: Permissions;
}

export const startPlugin = ({
	lent,
	onProblem,
	onStopped,
	pack: { main, manifest },
	permissions,
}: Start): Running => {
	const { port1: port, port2: pluginPort } = new MessageChannel();
	const { port1: control, port2: controlPort } = new MessageChannel();
	const frame = document.createElement("iframe");
	let stopped = false;
	let loaded = false;
	let calls = 0;
	let missed = 0;
	let busy = 0;
	let busySince = performance.now();
	let received = 0;
	let second = 0;

	const stop = () => {
		stopped = true;
		clearInterval(ticks);
		port.close();
		control.close();
		// Takes the worker with it, and every worker that one started.
		frame.remove();
	};
	const end = (reason: string) => {
		if (!stopped) {
			stop();
			onStopped(reason);
		}
	};
	const ticks = setInterval(() => {
		missed += 1;
		if (missed > MISSED_TICKS) {
			end("It did not answer, so it was stopped.");
			return;
		}
		port.postMessage({ type: "ping" });
	}, TICK_MS);

	/** Counts how long `work` for the plugin takes, and stops one that costs too much. */
	const timed = (work: () => void) => {
		const start = performance.now();
		if (start - busySince > TICK_MS) {
			busy = 0;
			busySince = start;
		}
		work();
		busy += performance.now() - start;
		if (busy > BUSY_MS) {
			end("It kept Ground busy, so it was stopped.");
		}
	};

	const answer = async (id: number, method: string, args: unknown) => {
		calls += 1;
		try {
			if (calls > CALLS_AT_ONCE) {
				throw new Error("Too many calls at once.");
			}
			const value = await runCall(method, args, permissions, lent);
			timed(() => port.postMessage({ id, ok: true, type: "result", value }));
		} catch (error) {
			port.postMessage({
				error: error instanceof Error ? error.message : String(error),
				id,
				ok: false,
				type: "result",
			});
		} finally {
			calls -= 1;
		}
	};

	/** Counts what comes in, so a plugin cannot keep the window busy with messages. */
	const flooded = (): boolean => {
		const now = Math.floor(performance.now() / SECOND_MS);
		received = now === second ? received + 1 : 1;
		second = now;
		return received > MESSAGES_A_SECOND;
	};

	/** Does `work` for a message, unless the plugin sent too many. */
	const handle = (work: () => void) => {
		if (stopped) {
			return;
		}
		if (flooded()) {
			end("It sent too many messages, so it was stopped.");
			return;
		}
		timed(work);
	};

	const receive = (data: unknown) => {
		const read = message.safeParse(data);
		if (!read.success) {
			return;
		}
		switch (read.data.type) {
			case "call":
				answer(read.data.id, read.data.method, read.data.args);
				break;
			case "pong":
				missed = 0;
				break;
			default:
				onProblem(read.data.message);
		}
	};
	// An event takes its data apart when it is read, which counts as well.
	port.onmessage = (event) => handle(() => receive(event.data));
	control.onmessage = (event) =>
		handle(() => onProblem(String(event.data).slice(0, 500)));

	frame.ariaHidden = "true";
	frame.hidden = true;
	frame.referrerPolicy = "no-referrer";
	frame.setAttribute("sandbox", SANDBOX);
	frame.tabIndex = -1;
	frame.title = manifest.name;
	frame.srcdoc = runnerDocument();
	frame.addEventListener("load", () => {
		// Nothing of ours loads twice, so a second document is one it went to.
		if (loaded) {
			end("It tried to open another address, so it was stopped.");
			return;
		}
		loaded = true;
		frame.contentWindow?.postMessage(
			workerSource({ id: manifest.id, version: manifest.version }, main),
			"*",
			[pluginPort, controlPort]
		);
	});
	document.body.append(frame);

	return {
		send: (to) => {
			if (!stopped) {
				port.postMessage(to);
			}
		},
		stop,
	};
};
