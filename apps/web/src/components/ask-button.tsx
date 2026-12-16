"use client";

import { cn } from "@ground/ui/lib/utils";
import { SparklesIcon } from "lucide-react";
import { useEffect } from "react";
import { chatReady, useChatModel } from "@/lib/chat-model";
import { askShortcut } from "@/lib/shortcuts";

/** Opens and closes Ask AI (ask-panel.tsx), also with Ctrl J. Only there once a chat model answers. */
export function AskButton({
	className,
	onOpenChange,
	open,
}: {
	className: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const ready = chatReady(useChatModel());

	useEffect(() => {
		if (!ready) {
			return;
		}
		const onKey = (event: KeyboardEvent) => {
			if (
				event.key.toLowerCase() === "j" &&
				(event.metaKey || event.ctrlKey) &&
				!event.shiftKey &&
				!event.altKey
			) {
				event.preventDefault();
				event.stopPropagation();
				onOpenChange(!open);
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [ready, open, onOpenChange]);

	if (!ready) {
		return null;
	}
	return (
		<button
			aria-label="Ask AI"
			aria-pressed={open}
			className={cn(className, open && "bg-accent text-foreground")}
			onClick={() => onOpenChange(!open)}
			title={`Ask AI (${askShortcut()})`}
			type="button"
		>
			<SparklesIcon className="size-4" />
		</button>
	);
}
