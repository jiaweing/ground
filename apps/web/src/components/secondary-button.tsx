"use client";

import { cn } from "@ground/ui/lib/utils";
import type { ReactNode } from "react";

/** The settings button: `--muted` fill, 32 px tall. */
export function SecondaryButton({
	children,
	className,
	disabled,
	onClick,
}: {
	children: ReactNode;
	/** `bg-background` when the button sits on a `--muted` row. */
	className?: string;
	disabled?: boolean;
	onClick: () => void;
}) {
	return (
		<button
			className={cn(
				"tap-h h-8 shrink-0 rounded-full bg-muted px-3 font-medium text-sm hover:bg-accent disabled:opacity-50",
				className
			)}
			disabled={disabled}
			onClick={onClick}
			type="button"
		>
			{children}
		</button>
	);
}
