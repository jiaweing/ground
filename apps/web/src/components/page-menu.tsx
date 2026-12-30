"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
} from "@ground/ui/components/dropdown-menu";
import {
	CopyIcon,
	FolderInputIcon,
	PencilIcon,
	PlusIcon,
	Trash2Icon,
} from "lucide-react";
import { type MouseEvent, type RefObject, useRef } from "react";

export const isMac = (): boolean =>
	typeof navigator !== "undefined" && navigator.userAgent.includes("Mac");

/** Keys shown in the menus, as each system writes them. */
const keys = () =>
	isMac()
		? { duplicate: "⌘D", rename: "F2", trash: "⌫" }
		: { duplicate: "Ctrl+D", rename: "F2", trash: "Del" };

/** A point for a menu opened with a right-click. */
export const pointAnchor = (x: number, y: number) => ({
	getBoundingClientRect: () => DOMRect.fromRect({ height: 0, width: 0, x, y }),
});

export type MenuAnchor =
	| RefObject<HTMLButtonElement | null>
	| ReturnType<typeof pointAnchor>;

/**
 * Where a context menu opens: at the pointer, or below the element when the
 * keyboard opened it (Shift F10, the menu key).
 */
export const menuPoint = (event: MouseEvent<HTMLElement>) => {
	if (event.clientX === 0 && event.clientY === 0) {
		const rect = event.currentTarget.getBoundingClientRect();
		return pointAnchor(rect.left + 24, rect.bottom);
	}
	return pointAnchor(event.clientX, event.clientY);
};

/** The New item's label: at the top level, in a database or in a page. */
const newLabelFor = (topLevel: boolean, database: boolean): string => {
	if (topLevel) {
		return "New page";
	}
	return database ? "New row" : "New page inside";
};

/** A menu item's keys, when the menu shows them. */
function Shortcut({ keys: text }: { keys: string | undefined }) {
	return text ? <DropdownMenuShortcut>{text}</DropdownMenuShortcut> : null;
}

/**
 * The menu for a page, a folder or the space below the pages: a new page
 * inside, Rename, Duplicate, Move to and Move to trash, for one page or
 * `count`. Leave an action out to leave out its item.
 */
export function PageMenu({
	anchor,
	count = 1,
	database = false,
	onClose,
	onCreate,
	onDuplicate,
	onMoveTo,
	onRename,
	onTrash,
	shortcuts = false,
	topLevel = false,
}: {
	anchor: MenuAnchor;
	count?: number;
	/** A database page: "New row" rather than a page inside. */
	database?: boolean;
	onClose: () => void;
	onCreate?: () => void;
	onDuplicate?: () => void;
	onMoveTo?: () => void;
	onRename?: () => void;
	onTrash?: () => void;
	/** Show the sidebar's keys; they work while a sidebar row has the focus. */
	shortcuts?: boolean;
	/** The space below the pages: "New page" at the top level. */
	topLevel?: boolean;
}) {
	const run = (action: () => void) => () => {
		onClose();
		action();
	};
	// Move to opens a picker, which keeps the focus the menu would hand back.
	const toPicker = useRef(false);
	const key = shortcuts ? keys() : undefined;
	const several = count > 1;
	const first =
		onCreate && !several ? (
			<DropdownMenuItem onClick={run(onCreate)}>
				<PlusIcon />
				{newLabelFor(topLevel, database)}
			</DropdownMenuItem>
		) : null;
	const middle = [
		onRename && !several ? (
			<DropdownMenuItem key="rename" onClick={run(onRename)}>
				<PencilIcon />
				Rename
				<Shortcut keys={key?.rename} />
			</DropdownMenuItem>
		) : null,
		onDuplicate ? (
			<DropdownMenuItem key="duplicate" onClick={run(onDuplicate)}>
				<CopyIcon />
				{several ? `Duplicate ${count} pages` : "Duplicate"}
				<Shortcut keys={key?.duplicate} />
			</DropdownMenuItem>
		) : null,
		onMoveTo ? (
			<DropdownMenuItem
				key="move"
				onClick={() => {
					toPicker.current = true;
					run(onMoveTo)();
				}}
			>
				<FolderInputIcon />
				{several ? `Move ${count} pages to…` : "Move to…"}
			</DropdownMenuItem>
		) : null,
	].filter(Boolean);
	return (
		<DropdownMenu
			defaultOpen
			modal={false}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
		>
			<DropdownMenuContent
				anchor={anchor}
				className="w-max min-w-56 max-w-[calc(100vw-24px)]"
				finalFocus={() => !toPicker.current}
			>
				{first}
				{first && middle.length > 0 ? <DropdownMenuSeparator /> : null}
				{middle}
				{onTrash ? (
					<>
						{first || middle.length > 0 ? <DropdownMenuSeparator /> : null}
						<DropdownMenuItem onClick={run(onTrash)} variant="destructive">
							<Trash2Icon />
							{several ? `Move ${count} pages to trash` : "Move to trash"}
							<Shortcut keys={key?.trash} />
						</DropdownMenuItem>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
