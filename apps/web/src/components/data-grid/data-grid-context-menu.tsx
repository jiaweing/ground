"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import {
	type ReactTable,
	type RowData,
	Subscribe,
} from "@tanstack/react-table";
import { CopyIcon, EraserIcon, ScissorsIcon, Trash2Icon } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { ContextMenuState } from "@/lib/data-grid-types";

interface DataGridContextMenuProps<TData extends RowData> {
	dataGridRef: React.RefObject<HTMLDivElement | null>;
	table: ReactTable<DataGridFeatures, TData, unknown>;
}

export function DataGridContextMenu<TData extends RowData>(
	props: DataGridContextMenuProps<TData>
) {
	return (
		<Subscribe source={props.table.atoms.contextMenu}>
			{(contextMenu) =>
				contextMenu.open ? (
					<ContextMenu {...props} contextMenu={contextMenu} />
				) : null
			}
		</Subscribe>
	);
}

interface ContextMenuProps<TData extends RowData>
	extends DataGridContextMenuProps<TData> {
	contextMenu: ContextMenuState;
}

const ContextMenu = React.memo(ContextMenuImpl, (prev, next) => {
	if (prev.contextMenu.open !== next.contextMenu.open) {
		return false;
	}
	if (!next.contextMenu.open) {
		return true;
	}
	return (
		prev.contextMenu.x === next.contextMenu.x &&
		prev.contextMenu.y === next.contextMenu.y
	);
}) as typeof ContextMenuImpl;

function ContextMenuImpl<TData extends RowData>({
	table,
	dataGridRef,
	contextMenu,
}: ContextMenuProps<TData>) {
	const canEditCells = table.getCanEditSelectedCells();
	const canDeleteRows = table.getCanDeleteRows();

	const triggerStyle = React.useMemo<React.CSSProperties>(
		() => ({
			background: "transparent",
			border: "none",
			height: "1px",
			left: `${contextMenu.x}px`,
			margin: 0,
			opacity: 0,
			padding: 0,
			pointerEvents: "none",
			position: "fixed",
			top: `${contextMenu.y}px`,
			width: "1px",
		}),
		[contextMenu.x, contextMenu.y]
	);

	const onFinalFocus = React.useCallback(() => {
		const focusedCell = table.getFocusedCell();
		if (focusedCell && table.options.onCellFocus) {
			table.options.onCellFocus({
				columnId: focusedCell.column.id,
				rowId: focusedCell.row.id,
			});
			return false;
		}
		dataGridRef.current?.focus();
		return false;
	}, [table, dataGridRef]);

	const onOpenChange = React.useCallback(
		(open: boolean) => {
			if (!open) {
				table.closeContextMenu();
			}
		},
		[table]
	);

	const onCopy = React.useCallback(() => {
		void table.copySelectedCells();
	}, [table]);

	const onCut = React.useCallback(() => {
		void table.cutSelectedCells();
	}, [table]);

	const onClear = React.useCallback(() => {
		const clearedCount = table.clearCells(table.getSelectedCells());
		if (clearedCount === 0) {
			return;
		}

		toast.success(
			`${clearedCount} cell${clearedCount === 1 ? "" : "s"} cleared`
		);
	}, [table]);

	const onDelete = React.useCallback(() => {
		const rowIds = new Set(table.getSelectedCells().map((cell) => cell.rowId));
		if (rowIds.size === 0) {
			return;
		}

		table.deleteRows(Array.from(rowIds));

		toast.success(`${rowIds.size} row${rowIds.size === 1 ? "" : "s"} deleted`);
	}, [table]);

	return (
		<DropdownMenu onOpenChange={onOpenChange} open={contextMenu.open}>
			<DropdownMenuTrigger style={triggerStyle} />
			<DropdownMenuContent
				align="start"
				className="w-48"
				data-grid-popover=""
				finalFocus={onFinalFocus}
			>
				<DropdownMenuItem onClick={onCopy}>
					<CopyIcon />
					Copy
				</DropdownMenuItem>
				<DropdownMenuItem disabled={!canEditCells} onClick={onCut}>
					<ScissorsIcon />
					Cut
				</DropdownMenuItem>
				<DropdownMenuItem disabled={!canEditCells} onClick={onClear}>
					<EraserIcon />
					Clear
				</DropdownMenuItem>
				{canDeleteRows && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem onClick={onDelete} variant="destructive">
							<Trash2Icon />
							Delete rows
						</DropdownMenuItem>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
