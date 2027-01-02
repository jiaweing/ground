"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { SANDBOX, viewDocument } from "@/lib/plugins/frame";
import type { OpenPanel } from "@/lib/plugins/state";

const fromView = z.discriminatedUnion("type", [
	z.object({
		action: z.string(),
		fields: z.record(z.string(), z.union([z.boolean(), z.string()])),
		type: z.literal("action"),
		value: z.string(),
	}),
	z.object({ type: z.literal("close") }),
	z.object({ type: z.literal("drawn") }),
]);

/** The app's colours a panel can use, as the same CSS variables. */
const COLORS = [
	"--accent",
	"--accent-foreground",
	"--background",
	"--destructive",
	"--foreground",
	"--muted",
	"--muted-foreground",
	"--primary",
	"--primary-foreground",
];

const themeNow = (): Record<string, string> => {
	const style = getComputedStyle(document.documentElement);
	return Object.fromEntries([
		...COLORS.map((name) => [name, style.getPropertyValue(name).trim()]),
		["color-scheme", style.colorScheme],
	]);
};

/**
 * A plugin's panel in a sandboxed frame (frame.ts). The frame has an origin of
 * its own and no network, and no code of the plugin: it gets HTML to show and
 * says which button was pressed.
 */
export function PluginView({
	onClose,
	panel: { act, html, styles, title },
}: {
	onClose: () => void;
	panel: OpenPanel;
}) {
	const [source] = useState(viewDocument);
	const [port, setPort] = useState<MessagePort | null>(null);
	const frame = useRef<HTMLIFrameElement>(null);
	const connected = useRef<boolean>(false);
	const [drawing, setDrawing] = useState(false);
	const sent = useRef<string | null>(null);

	const onLoad = () => {
		// It loads once. Another document in there is not ours to talk to.
		if (connected.current) {
			onClose();
			return;
		}
		connected.current = true;
		const { port1, port2 } = new MessageChannel();
		frame.current?.contentWindow?.postMessage("ground", "*", [port2]);
		setPort(port1);
	};

	useEffect(() => () => port?.close(), [port]);

	useEffect(() => {
		if (!port) {
			return;
		}
		port.onmessage = ({ data }) => {
			const read = fromView.safeParse(data);
			if (!read.success) {
				return;
			}
			if (read.data.type === "close") {
				onClose();
				return;
			}
			if (read.data.type === "drawn") {
				setDrawing(false);
				return;
			}
			const { action, fields, value } = read.data;
			act({ action, fields, value });
		};
	}, [act, onClose, port]);

	useEffect(() => {
		if (!port) {
			return;
		}
		const send = () => port.postMessage({ theme: themeNow(), type: "theme" });
		send();
		const watch = new MutationObserver(send);
		watch.observe(document.documentElement, {
			attributeFilter: ["class", "style"],
		});
		return () => watch.disconnect();
	}, [port]);

	useEffect(() => {
		port?.postMessage({ styles, type: "styles" });
	}, [port, styles]);

	// One at a time, the latest next: a plugin can draw faster than this shows.
	useEffect(() => {
		if (port && html !== null && !drawing && html !== sent.current) {
			sent.current = html;
			setDrawing(true);
			port.postMessage({ html, type: "html" });
		}
	}, [drawing, html, port]);

	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onLoad is the frame being ready, not a person
		<iframe
			aria-busy={html === null}
			className="block size-full border-0 bg-transparent"
			onLoad={onLoad}
			ref={frame}
			referrerPolicy="no-referrer"
			sandbox={SANDBOX}
			srcDoc={source}
			title={title}
		/>
	);
}
