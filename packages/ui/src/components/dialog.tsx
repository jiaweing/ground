"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { DrawerHandle } from "@ground/ui/components/drawer-handle";
import { usePhoneDrawer } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import { type ComponentProps, type ReactNode, useRef } from "react";

/** The scrim behind a dialog; on phones it fades with the drawer's slide. */
const DIALOG_BACKDROP =
	"fixed inset-0 z-50 bg-foreground/20 max-md:transition-opacity max-md:duration-240 max-md:data-ending-style:opacity-0 max-md:data-starting-style:opacity-0 dark:bg-black/50";

/**
 * A modal card: centred on desktop and iPad (size it with `className`), a
 * bottom drawer on phones that opens at half the screen, pulls up to nearly all
 * of it and closes on a swipe down (docs/design/app-ui.md, Drawers and sheets). Esc or a tap on the scrim
 * closes it.
 */
function Dialog({
	children,
	className,
	description,
	finalFocus,
	initialFocus,
	onOpenChange,
	open,
	title,
}: {
	children: ReactNode;
	className?: string;
	description: string;
	/** Where the focus goes on close; back to what opened it by default. */
	finalFocus?: DialogPrimitive.Popup.Props["finalFocus"];
	/** What takes the focus on open; the first button or field by default. */
	initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
	onOpenChange: (open: boolean) => void;
	open: boolean;
	title: string;
}) {
	const actions = useRef<DialogPrimitive.Root.Actions | null>(null);
	const panel = usePhoneDrawer<HTMLDivElement>(() => actions.current?.close());
	return (
		<DialogPrimitive.Root
			actionsRef={actions}
			onOpenChange={onOpenChange}
			open={open}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop
					className={DIALOG_BACKDROP}
					data-slot="dialog-backdrop"
				/>
				<DialogPrimitive.Popup
					className={cn(
						"fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] max-w-[90vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-(--drawer-radius) bg-popover text-popover-foreground shadow-float outline-none",
						className
					)}
					data-phone-drawer="pin panel"
					data-slot="dialog"
					finalFocus={finalFocus}
					initialFocus={initialFocus}
					ref={panel}
				>
					<DrawerHandle />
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
}: ComponentProps<typeof DialogPrimitive.Close>) {
	return (
		<DialogPrimitive.Close
			className={cn(className)}
			data-slot="dialog-close"
			{...props}
		/>
	);
}

export { DIALOG_BACKDROP, Dialog, DialogClose };
