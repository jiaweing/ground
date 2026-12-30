"use client";

import { useEffect, useState } from "react";
import { SecondaryButton } from "@/components/secondary-button";

type State = "copied" | "failed" | "idle";

const SHOWN_MS = 1500;

/** Copies a text, and says so for a moment. */
export function CopyButton({
	className,
	label,
	read,
}: {
	className?: string;
	label: string;
	read: () => Promise<string> | string;
}) {
	const [state, setState] = useState<State>("idle");
	useEffect(() => {
		if (state === "idle") {
			return;
		}
		const timer = setTimeout(() => setState("idle"), SHOWN_MS);
		return () => clearTimeout(timer);
	}, [state]);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(await read());
			setState("copied");
		} catch {
			setState("failed");
		}
	};
	const labels: Record<State, string> = {
		copied: "Copied",
		failed: "Could not copy",
		idle: label,
	};
	return (
		<SecondaryButton className={className} onClick={copy}>
			<span aria-live="polite">{labels[state]}</span>
		</SecondaryButton>
	);
}
