import { afterAll, beforeAll, expect, test } from "bun:test";
import { NO_PERMISSIONS } from "@ground/plugin-api/permissions";
import type { Lent } from "../src/lib/plugins/calls";
import { type Start, startPlugin } from "../src/lib/plugins/run";

const page = globalThis.document;
let ports: MessagePort[] = [];

/** A frame that hands its ports to the test, which then plays the plugin. */
const fakeFrame = () => ({
	addEventListener: (_: string, load: () => void) => queueMicrotask(load),
	contentWindow: {
		postMessage: (_: string, __: string, given: MessagePort[]) => {
			ports = given;
		},
	},
	remove: () => undefined,
	setAttribute: () => undefined,
});

beforeAll(() => {
	globalThis.document = {
		body: { append: () => undefined },
		createElement: fakeFrame,
	} as unknown as Document;
});
afterAll(() => {
	globalThis.document = page;
});

/** Starts a plugin, lets `act` be it, and gives why it was stopped. */
const stoppedFor = (
	act: (port: MessagePort, control: MessagePort) => void,
	lent: Partial<Lent> = {}
): Promise<string> =>
	new Promise((resolve) => {
		startPlugin({
			lent: lent as Lent,
			onProblem: () => undefined,
			onStopped: resolve,
			pack: {
				main: "",
				manifest: { id: "probe", name: "Probe", version: "1.0.0" },
			} as Start["pack"],
			permissions: NO_PERMISSIONS,
		});
		queueMicrotask(() => {
			const [port, control] = ports;
			if (port && control) {
				act(port, control);
			}
		});
	});

test("errors without end stop a plugin, as messages do", async () => {
	const reason = await stoppedFor((_, control) => {
		for (let sent = 0; sent < 2000; sent += 1) {
			control.postMessage("Uncaught Error");
		}
	});
	expect(reason).toContain("too many messages");
});

test("a few calls that take long stop a plugin", async () => {
	const reason = await stoppedFor(
		(port) => {
			for (let id = 0; id < 3; id += 1) {
				port.postMessage({
					args: null,
					id,
					method: "settings.get",
					type: "call",
				});
			}
		},
		{
			settings: () => {
				const end = performance.now() + 900;
				while (performance.now() < end) {
					// Keeps the window busy.
				}
				return {};
			},
		}
	);
	expect(reason).toContain("kept Ground busy");
});
