"use client";

import { cn } from "@ground/ui/lib/utils";
import { type ReactNode, useEffect, useRef } from "react";

/**
 * A side drawer for phones and narrow windows (docs/design/app-ui.md,
 * Drawers and sheets). It floats as a card running top to bottom on its side,
 * one gap from the edges; `header` and `footer` stay pinned while the body
 * scrolls inside it. Esc or a tap on the scrim closes it.
 */
export function Drawer({
	children,
	className,
	footer,
	header,
	label,
	onClose,
	open,
	side = "left",
}: {
	children: ReactNode;
	className?: string;
	footer?: ReactNode;
	header?: ReactNode;
	label: string;
	onClose: () => void;
	open: boolean;
	side?: "left" | "right";
}) {
	const panel = useRef<HTMLDivElement>(null);
	// Focus moves to the drawer once, when it opens. Callers pass a new onClose
	// on every render, so focusing in the effect below would pull the caret out
	// of a field inside the drawer after each keystroke.
	useEffect(() => {
		if (open) {
			panel.current?.focus();
		}
	}, [open]);
	useEffect(() => {
		if (!open) {
			return;
		}
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				onClose();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open, onClose]);
	if (!open) {
		return null;
	}
	return (
		<div className="fixed inset-0 z-50" data-slot="drawer">
			<button
				aria-label="Close"
				className="fade-in-0 absolute inset-0 animate-in bg-foreground/30 duration-150 dark:bg-black/50"
				onClick={onClose}
				tabIndex={-1}
				type="button"
			/>
			<div
				aria-label={label}
				aria-modal="true"
				className={cn(
					"absolute top-[calc(var(--drawer-gap)+env(safe-area-inset-top))] bottom-[calc(var(--drawer-gap)+env(safe-area-inset-bottom))] grid w-[min(85vw,320px)] animate-in grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-(--drawer-radius) bg-popover text-popover-foreground shadow-float outline-none duration-150 ease-out",
					side === "left"
						? "slide-in-from-left-4 left-[calc(var(--drawer-gap)+env(safe-area-inset-left))]"
						: "slide-in-from-right-4 right-[calc(var(--drawer-gap)+env(safe-area-inset-right))]",
					className
				)}
				ref={panel}
				role="dialog"
				tabIndex={-1}
			>
				<div>{header}</div>
				<div className="overflow-y-auto overscroll-contain">{children}</div>
				<div>{footer}</div>
			</div>
		</div>
	);
}
