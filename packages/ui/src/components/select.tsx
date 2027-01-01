"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { DrawerHandle } from "@ground/ui/components/drawer-handle";
import { usePhoneDrawer } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { createContext, type RefObject, useContext, useRef } from "react";

type SelectActions = RefObject<SelectPrimitive.Root.Actions | null>;

/** The nearest select, so its drawer can close it on a swipe. */
const SelectActionsContext = createContext<SelectActions | null>(null);

/**
 * A list to pick from: below its trigger on desktop and iPad, a bottom drawer
 * on phones (docs/design/app-ui.md, Drawers and sheets).
 */
function Select<Value, Multiple extends boolean | undefined = false>({
	actionsRef,
	...props
}: SelectPrimitive.Root.Props<Value, Multiple>) {
	const own = useRef<SelectPrimitive.Root.Actions | null>(null);
	const actions = actionsRef ?? own;
	return (
		<SelectActionsContext.Provider value={actions}>
			<SelectPrimitive.Root actionsRef={actions} {...props} />
		</SelectActionsContext.Provider>
	);
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
	return (
		<SelectPrimitive.Group
			className={cn("scroll-my-1", className)}
			data-slot="select-group"
			{...props}
		/>
	);
}

function SelectGroupLabel({
	className,
	...props
}: SelectPrimitive.GroupLabel.Props) {
	return (
		<SelectPrimitive.GroupLabel
			className={cn("px-3 py-2 text-muted-foreground text-xs", className)}
			data-slot="select-group-label"
			{...props}
		/>
	);
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
	return (
		<SelectPrimitive.Value
			className={cn("flex min-w-0 flex-1 truncate text-left", className)}
			data-slot="select-value"
			{...props}
		/>
	);
}

function SelectTrigger({
	className,
	children,
	...props
}: SelectPrimitive.Trigger.Props) {
	return (
		<SelectPrimitive.Trigger
			className={cn(
				"tap-h flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-3xl bg-muted pr-2.5 pl-3 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:bg-accent disabled:pointer-events-none disabled:opacity-50 data-popup-open:bg-accent data-placeholder:text-muted-foreground [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
				className
			)}
			data-slot="select-trigger"
			{...props}
		>
			{children}
			<SelectPrimitive.Icon
				render={<ChevronDownIcon className="text-muted-foreground" />}
			/>
		</SelectPrimitive.Trigger>
	);
}

function SelectContent({
	align = "start",
	alignItemWithTrigger = false,
	alignOffset = 0,
	className,
	children,
	side = "bottom",
	sideOffset = 4,
	ref,
	...props
}: SelectPrimitive.Popup.Props &
	Pick<
		SelectPrimitive.Positioner.Props,
		"align" | "alignItemWithTrigger" | "alignOffset" | "side" | "sideOffset"
	>) {
	const actions = useContext(SelectActionsContext);
	const panel = usePhoneDrawer(() => actions?.current?.close(), ref);
	return (
		<SelectPrimitive.Portal>
			<SelectPrimitive.Backdrop data-phone-drawer="backdrop" />
			<SelectPrimitive.Positioner
				align={align}
				alignItemWithTrigger={alignItemWithTrigger}
				alignOffset={alignOffset}
				className="isolate z-50 outline-none"
				data-phone-drawer="pin"
				side={side}
				sideOffset={sideOffset}
			>
				<SelectPrimitive.Popup
					className={cn(
						"cn-menu-target cn-menu-translucent data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:fade-in-0 data-open:zoom-in-95 data-closed:fade-out-0 data-closed:zoom-out-95 relative z-50 max-h-(--available-height) w-(--anchor-width) min-w-36 origin-(--transform-origin) overflow-y-auto overflow-x-hidden overscroll-contain rounded-3xl bg-popover p-1.5 text-popover-foreground shadow-float outline-none duration-100 data-closed:animate-out data-open:animate-in data-closed:overflow-hidden",
						className
					)}
					data-phone-drawer="panel"
					data-slot="select-content"
					ref={panel}
					{...props}
				>
					<DrawerHandle hidden />
					<SelectPrimitive.List>{children}</SelectPrimitive.List>
				</SelectPrimitive.Popup>
			</SelectPrimitive.Positioner>
		</SelectPrimitive.Portal>
	);
}

function SelectItem({
	className,
	children,
	...props
}: SelectPrimitive.Item.Props) {
	return (
		<SelectPrimitive.Item
			className={cn(
				"tap-h relative flex w-full cursor-default select-none items-center gap-2.5 rounded-2xl py-2 pr-8 pl-3 text-sm outline-hidden data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-50 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
				className
			)}
			data-slot="select-item"
			{...props}
		>
			<SelectPrimitive.ItemText className="flex min-w-0 flex-1 flex-col gap-0.5">
				{children}
			</SelectPrimitive.ItemText>
			<SelectPrimitive.ItemIndicator
				render={
					<span className="pointer-events-none absolute right-2.5 flex size-4 items-center justify-center" />
				}
			>
				<CheckIcon />
			</SelectPrimitive.ItemIndicator>
		</SelectPrimitive.Item>
	);
}

function SelectSeparator({
	className,
	...props
}: SelectPrimitive.Separator.Props) {
	return (
		<SelectPrimitive.Separator
			className={cn("-mx-1.5 my-1.5 h-px bg-border", className)}
			data-slot="select-separator"
			{...props}
		/>
	);
}

export {
	Select,
	SelectContent,
	SelectGroup,
	SelectGroupLabel,
	SelectItem,
	SelectSeparator,
	SelectTrigger,
	SelectValue,
};
