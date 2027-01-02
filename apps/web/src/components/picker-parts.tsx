"use client";

import { Button } from "@ground/ui/components/button";
import { CommandItem } from "@ground/ui/components/command";
import { cn } from "@ground/ui/lib/utils";
import { EraserIcon, PinIcon, PinOffIcon, XIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import type { Note } from "@/hooks/use-memory";

/** What the lists that remember share: the command palette, "Move to" and the icon picker. */

/** On a row with `RowActions`, so its buttons show while it is selected. */
export const ROW_GROUP = "group/row";

/** A press leaves the focus where it is: in the search, or nowhere on a phone. */
export const keepFocus = (event: MouseEvent) => event.preventDefault();

function RowAction({
	children,
	label,
	onPress,
	reachable,
}: {
	children: ReactNode;
	label: string;
	onPress: () => void;
	reachable: boolean;
}) {
	return (
		<button
			aria-label={label}
			className="tap flex size-7 items-center justify-center rounded-full opacity-0 pointer-coarse:opacity-100 outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10 focus-visible:opacity-100 group-data-[selected=true]/row:opacity-100"
			onClick={(event) => {
				// The row itself opens on a click.
				event.stopPropagation();
				onPress();
			}}
			onKeyDown={(event) => {
				// The list would take Enter for the row.
				if (event.key === "Enter" || event.key === " ") {
					event.stopPropagation();
				}
			}}
			onMouseDown={keepFocus}
			tabIndex={reachable ? 0 : -1}
			title={label}
			type="button"
		>
			{children}
		</button>
	);
}

/**
 * The buttons at the end of a row: pin it, and take it out of recent when
 * there is an `onRemove`. Tab goes from the search to those of the selected row.
 */
export function RowActions({
	isPinned = false,
	isSelected,
	name,
	onPin,
	onRemove,
}: {
	isPinned?: boolean;
	isSelected: boolean;
	name: string;
	onPin?: () => void;
	onRemove?: () => void;
}) {
	return (
		<span className="-mr-1.5 ml-auto flex shrink-0 items-center">
			{onPin ? (
				<RowAction
					label={isPinned ? `Unpin ${name}` : `Pin ${name}`}
					onPress={onPin}
					reachable={isSelected}
				>
					{isPinned ? <PinOffIcon /> : <PinIcon />}
				</RowAction>
			) : null}
			{onRemove ? (
				<RowAction
					label={`Remove ${name} from recent`}
					onPress={onRemove}
					reachable={isSelected}
				>
					<XIcon />
				</RowAction>
			) : null}
		</span>
	);
}

/** The last row of a recent group: forgets the whole group. */
export function ClearRow({
	label,
	onClear,
	value,
}: {
	label: string;
	onClear: () => void;
	value: string;
}) {
	return (
		<CommandItem
			className="text-muted-foreground"
			onMouseDown={keepFocus}
			onSelect={onClear}
			value={value}
		>
			<span className="flex size-5 shrink-0 items-center justify-center">
				<EraserIcon />
			</span>
			{label}
		</CommandItem>
	);
}

/** The line under a list: what was just forgotten, with Undo. */
export function UndoLine({
	className,
	note,
	onUndo,
}: {
	className?: string;
	note: Note | null;
	onUndo: () => void;
}) {
	return (
		// Always there, so a screen reader hears it when it gets its text.
		<div
			className={cn(
				"flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground",
				note ? cn("min-h-9 px-4 pb-1.5", className) : null
			)}
			role="status"
		>
			{note ? (
				<span className="min-w-0 flex-1 truncate">{note.text}</span>
			) : null}
			{note?.undo ? (
				<Button
					className="tap-around relative text-foreground"
					onClick={onUndo}
					onMouseDown={keepFocus}
					size="xs"
					variant="ghost"
				>
					Undo
				</Button>
			) : null}
		</div>
	);
}
