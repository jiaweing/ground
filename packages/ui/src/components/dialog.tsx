"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cn } from "@ground/ui/lib/utils";
import type * as React from "react";

/**
 * A modal card: centred on desktop (size it with `className`), a floating bottom
 * sheet on phones that stops at half the screen (docs/design/app-ui.md, Drawers
 * and sheets). Esc or a click on the scrim closes it.
 */
function Dialog({
	children,
	className,
	description,
	initialFocus,
	onOpenChange,
	open,
	title,
}: {
	children: React.ReactNode;
	className?: string;
	description: string;
	/** What takes the focus on open; the first button or field by default. */
	initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
	onOpenChange: (open: boolean) => void;
	open: boolean;
	title: string;
}) {
	return (
		<DialogPrimitive.Root onOpenChange={onOpenChange} open={open}>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop
					className="fixed inset-0 z-50 bg-foreground/20 dark:bg-black/50"
					data-slot="dialog-backdrop"
				/>
				<DialogPrimitive.Popup
					className={cn(
						"fixed right-[calc(var(--drawer-gap)+env(safe-area-inset-right))] bottom-[calc(var(--drawer-gap)+env(safe-area-inset-bottom))] left-[calc(var(--drawer-gap)+env(safe-area-inset-left))] z-50 flex max-h-(--bottom-drawer-max-height) flex-col overflow-hidden rounded-(--drawer-radius) bg-popover text-popover-foreground shadow-float outline-none md:top-1/2 md:right-auto md:bottom-auto md:left-1/2 md:max-h-[85vh] md:max-w-[90vw] md:-translate-x-1/2 md:-translate-y-1/2",
						className
					)}
					data-slot="dialog"
					initialFocus={initialFocus}
				>
					<DialogPrimitive.Title className="sr-only">
						{title}
					</DialogPrimitive.Title>
					<DialogPrimitive.Description className="sr-only">
						{description}
					</DialogPrimitive.Description>
					{children}
				</DialogPrimitive.Popup>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}

function DialogClose({
	className,
	...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
	return (
		<DialogPrimitive.Close
			className={cn(className)}
			data-slot="dialog-close"
			{...props}
		/>
	);
}

export { Dialog, DialogClose };
