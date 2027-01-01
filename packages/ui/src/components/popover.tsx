"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { DrawerHandle } from "@ground/ui/components/drawer-handle";
import { usePhoneDrawer } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import {
	type ComponentProps,
	createContext,
	type RefObject,
	useContext,
	useRef,
} from "react";

type PopoverActions = RefObject<PopoverPrimitive.Root.Actions | null>;

/** The nearest popover, so its drawer can close it on a swipe. */
const PopoverActionsContext = createContext<PopoverActions | null>(null);

/**
 * A card that opens from its trigger: beside it on desktop and iPad, a bottom
 * drawer on phones (docs/design/app-ui.md, Drawers and sheets).
 */
function Popover({ actionsRef, ...props }: PopoverPrimitive.Root.Props) {
	const own = useRef<PopoverPrimitive.Root.Actions | null>(null);
	const actions = actionsRef ?? own;
	return (
		<PopoverActionsContext.Provider value={actions}>
			<PopoverPrimitive.Root
				actionsRef={actions}
				data-slot="popover"
				{...props}
			/>
		</PopoverActionsContext.Provider>
	);
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
	return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
	className,
	align = "center",
	alignOffset = 0,
	children,
	side = "bottom",
	sideOffset = 4,
	ref,
	...props
}: PopoverPrimitive.Popup.Props &
	Pick<
		PopoverPrimitive.Positioner.Props,
		"align" | "alignOffset" | "side" | "sideOffset"
	>) {
	const actions = useContext(PopoverActionsContext);
	const panel = usePhoneDrawer(() => actions?.current?.close(), ref);
	return (
		<PopoverPrimitive.Portal>
			<PopoverPrimitive.Backdrop data-phone-drawer="backdrop" />
			<PopoverPrimitive.Positioner
				align={align}
				alignOffset={alignOffset}
				className="isolate z-50"
				data-phone-drawer="pin"
				side={side}
				sideOffset={sideOffset}
			>
				<PopoverPrimitive.Popup
					className={cn(
						"data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:fade-in-0 data-open:zoom-in-95 data-closed:fade-out-0 data-closed:zoom-out-95 z-50 flex w-72 origin-(--transform-origin) flex-col gap-4 rounded-3xl bg-popover p-4 text-popover-foreground text-sm shadow-lg outline-hidden ring-1 ring-foreground/5 duration-100 data-closed:animate-out data-open:animate-in dark:ring-foreground/10",
						className
					)}
					data-phone-drawer="panel"
					data-slot="popover-content"
					ref={panel}
					{...props}
				>
					<DrawerHandle />
					{children}
				</PopoverPrimitive.Popup>
			</PopoverPrimitive.Positioner>
		</PopoverPrimitive.Portal>
	);
}

function PopoverHeader({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			className={cn("flex flex-col gap-1 text-sm", className)}
			data-slot="popover-header"
			{...props}
		/>
	);
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
	return (
		<PopoverPrimitive.Title
			className={cn("font-medium text-base", className)}
			data-slot="popover-title"
			{...props}
		/>
	);
}

function PopoverDescription({
	className,
	...props
}: PopoverPrimitive.Description.Props) {
	return (
		<PopoverPrimitive.Description
			className={cn("text-muted-foreground", className)}
			data-slot="popover-description"
			{...props}
		/>
	);
}

export {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
};
