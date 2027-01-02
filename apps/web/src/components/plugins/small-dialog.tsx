"use client";

import { Button } from "@ground/ui/components/button";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { XIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { words } from "@/components/plugins/words";

export interface Opens {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}

/** The head and body the plugin dialogs share. A bottom drawer on phones. */
export function SmallDialog({
	children,
	title,
	...props
}: Opens &
	Pick<
		ComponentProps<typeof Dialog>,
		"description" | "finalFocus" | "initialFocus"
	> & { children: ReactNode; title: string }) {
	return (
		<Dialog {...props} className="md:w-[440px]" title={title}>
			<div className="flex min-h-12 shrink-0 items-start justify-between gap-2 pr-2 pl-5">
				<h2 className="m-0 min-w-0 py-3 font-medium text-base [overflow-wrap:anywhere]">
					{title}
				</h2>
				<DialogClose
					aria-label="Close"
					className="tap mt-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pb-5">
				{children}
			</div>
		</Dialog>
	);
}

/** Cancel and the one thing the dialog is for, with what went wrong above them. */
export function Choice({
	action,
	destructive = false,
	label,
	onOpenChange,
}: {
	action: () => Promise<void>;
	destructive?: boolean;
	label: string;
	onOpenChange: (open: boolean) => void;
}) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const run = async () => {
		setBusy(true);
		setError(null);
		try {
			await action();
			onOpenChange(false);
		} catch (cause) {
			setError(words(cause));
		} finally {
			setBusy(false);
		}
	};
	return (
		<>
			{error ? (
				<p
					className="m-0 text-destructive text-sm [overflow-wrap:anywhere]"
					role="alert"
				>
					{error}
				</p>
			) : null}
			<div className="flex justify-end gap-2" data-phone-drawer="footer">
				<Button
					className="tap-h"
					onClick={() => onOpenChange(false)}
					variant="secondary"
				>
					Cancel
				</Button>
				<Button
					className="tap-h"
					disabled={busy}
					onClick={run}
					variant={destructive ? "destructive" : "default"}
				>
					{label}
				</Button>
			</div>
		</>
	);
}
