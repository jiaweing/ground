"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { DIALOG_BACKDROP } from "@ground/ui/components/dialog";
import { DrawerHandle } from "@ground/ui/components/drawer-handle";
import { usePhoneDrawer } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import { Command as CommandPrimitive, useCommandState } from "cmdk";
import { SearchIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useEffect, useRef } from "react";

function Command({
	className,
	...props
}: ComponentProps<typeof CommandPrimitive>) {
	return (
		<CommandPrimitive
			className={cn(
				"flex size-full flex-col overflow-hidden bg-popover text-popover-foreground",
				className
			)}
			data-slot="command"
			{...props}
		/>
	);
}

/** A palette in a dialog: 640 px wide, 12vh from the top on desktop, a bottom drawer on phones. */
function CommandDialog({
	children,
	className,
	description,
	onOpenChange,
	open,
	title,
}: {
	children: ReactNode;
	className?: string;
	description: string;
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
					data-slot="command-backdrop"
				/>
				<DialogPrimitive.Popup
					className={cn(
						"fixed top-[12vh] left-1/2 z-50 flex max-h-[min(480px,calc(100svh-16px))] w-[640px] max-w-[calc(100%-16px)] -translate-x-1/2 flex-col overflow-hidden rounded-4xl bg-popover shadow-float outline-none",
						className
					)}
					data-phone-drawer="pin panel"
					data-slot="command-dialog"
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

function CommandInput({
	className,
	...props
}: ComponentProps<typeof CommandPrimitive.Input>) {
	return (
		<div
			className="m-1.5 mb-1 flex h-10 pointer-coarse:h-11 shrink-0 items-center gap-2 rounded-full bg-foreground/5 px-3.5"
			data-slot="command-input-wrapper"
		>
			<SearchIcon className="size-4 shrink-0 text-muted-foreground" />
			<CommandPrimitive.Input
				className={cn(
					"h-full w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
					className
				)}
				data-slot="command-input"
				{...props}
			/>
		</div>
	);
}

function CommandList({
	className,
	...props
}: Omit<ComponentProps<typeof CommandPrimitive.List>, "ref">) {
	const list = useRef<HTMLDivElement>(null);
	const search = useCommandState((state) => state.search);
	const shown = useRef(search);
	// A new query starts at its first result. cmdk scrolls to the row that was
	// selected before it, which can now be anywhere; this runs after that.
	useEffect(() => {
		if (shown.current !== search) {
			shown.current = search;
			list.current?.scrollTo(0, 0);
		}
	}, [search]);
	return (
		<CommandPrimitive.List
			className={cn(
				"min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5",
				className
			)}
			data-slot="command-list"
			ref={list}
			{...props}
		/>
	);
}

function CommandEmpty({
	className,
	...props
}: ComponentProps<typeof CommandPrimitive.Empty>) {
	return (
		<CommandPrimitive.Empty
			className={cn(
				"px-3 py-6 text-center text-muted-foreground text-sm",
				className
			)}
			data-slot="command-empty"
			{...props}
		/>
	);
}

function CommandGroup({
	className,
	...props
}: ComponentProps<typeof CommandPrimitive.Group>) {
	return (
		<CommandPrimitive.Group
			className={cn(
				"[&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-8 [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:text-xs",
				className
			)}
			data-slot="command-group"
			{...props}
		/>
	);
}

function CommandItem({
	className,
	...props
}: ComponentProps<typeof CommandPrimitive.Item>) {
	return (
		<CommandPrimitive.Item
			className={cn(
				"tap-h relative flex h-9 cursor-default select-none items-center gap-2.5 rounded-2xl px-3 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[disabled=true]:opacity-50 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
				className
			)}
			data-slot="command-item"
			{...props}
		/>
	);
}

function CommandShortcut({ className, ...props }: ComponentProps<"span">) {
	return (
		<span
			className={cn(
				"ml-auto pointer-coarse:hidden text-muted-foreground text-xs",
				className
			)}
			data-slot="command-shortcut"
			{...props}
		/>
	);
}

export {
	Command,
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandShortcut,
};
