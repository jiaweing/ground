"use client";

import { Button } from "@ground/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import type {
	CellContext,
	ColumnDef,
	Row,
	RowData,
} from "@tanstack/react-table";
import { Ellipsis } from "lucide-react";
import type * as React from "react";
import type { DataGridFeatures } from "@/lib/data-grid-features";

type DataGridActionsContext<TData extends RowData> = Pick<
	CellContext<DataGridFeatures, TData>,
	"row" | "table"
>;

interface GetDataGridActionsColumnOptions<TData extends RowData>
	extends Omit<
		Partial<ColumnDef<DataGridFeatures, TData>>,
		"id" | "header" | "cell"
	> {
	actions: (context: DataGridActionsContext<TData>) => React.ReactNode;
	getAriaLabel?: (row: Row<DataGridFeatures, TData>) => string;
}

export function getDataGridActionsColumn<TData extends RowData>({
	actions,
	getAriaLabel = (row) => `Open actions for row ${row.getDisplayIndex() + 1}`,
	size = 56,
	minSize = size,
	enableHiding = false,
	enableResizing = false,
	enableSorting = false,
	...props
}: GetDataGridActionsColumnOptions<TData>): ColumnDef<DataGridFeatures, TData> {
	return {
		cell: ({ row, table }) => (
			<DataGridActionsCell
				actions={actions}
				getAriaLabel={getAriaLabel}
				row={row}
				table={table}
			/>
		),
		enableHiding,
		enableResizing,
		enableSorting,
		header: () => <span className="sr-only">Actions</span>,
		id: "actions",
		minSize,
		size,
		...props,
	};
}

interface DataGridActionsCellProps<TData extends RowData>
	extends DataGridActionsContext<TData> {
	actions: (context: DataGridActionsContext<TData>) => React.ReactNode;
	getAriaLabel: (row: Row<DataGridFeatures, TData>) => string;
}

function DataGridActionsCell<TData extends RowData>({
	table,
	row,
	actions,
	getAriaLabel,
}: DataGridActionsCellProps<TData>) {
	return (
		<div className="-mx-3 flex justify-center">
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label={getAriaLabel(row)}
							className="size-6 translate-y-[-0.5px] text-muted-foreground transition-none data-popup-open:bg-accent"
							size="icon-sm"
							tabIndex={-1}
							variant="ghost"
						/>
					}
				>
					<Ellipsis />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" data-grid-popover>
					{actions({ row, table })}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
