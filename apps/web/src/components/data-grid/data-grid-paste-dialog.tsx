"use client";

import { Button } from "@ground/ui/components/button";
import { Dialog } from "@ground/ui/components/dialog";
import { cn } from "@ground/ui/lib/utils";
import {
	type ReactTable,
	type RowData,
	Subscribe,
} from "@tanstack/react-table";
import * as React from "react";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { PasteDialogState } from "@/lib/data-grid-types";

interface DataGridPasteDialogProps<TData extends RowData> {
	table: ReactTable<DataGridFeatures, TData, unknown>;
}

export function DataGridPasteDialog<TData extends RowData>({
	table,
}: DataGridPasteDialogProps<TData>) {
	return (
		<Subscribe source={table.atoms.pasteDialog}>
			{(pasteDialog) =>
				pasteDialog.open ? (
					<PasteDialog pasteDialog={pasteDialog} table={table} />
				) : null
			}
		</Subscribe>
	);
}

interface PasteDialogProps<TData extends RowData>
	extends DataGridPasteDialogProps<TData> {
	pasteDialog: PasteDialogState;
}

const PasteDialog = React.memo(PasteDialogImpl, (prev, next) => {
	if (prev.table !== next.table) {
		return false;
	}
	if (prev.pasteDialog.open !== next.pasteDialog.open) {
		return false;
	}
	if (!next.pasteDialog.open) {
		return true;
	}
	return prev.pasteDialog.rowsNeeded === next.pasteDialog.rowsNeeded;
}) as typeof PasteDialogImpl;

function PasteDialogImpl<TData extends RowData>({
	table,
	pasteDialog,
}: PasteDialogProps<TData>) {
	const expandRadioRef = React.useRef<HTMLInputElement | null>(null);

	const onOpenChange = React.useCallback(
		(open: boolean) => {
			if (!open) {
				table.resetPasteDialog(true);
			}
		},
		[table]
	);

	const onCancel = React.useCallback(() => {
		table.resetPasteDialog(true);
	}, [table]);

	const onContinue = React.useCallback(() => {
		void table.pasteCells({
			expandRows: expandRadioRef.current?.checked ?? false,
		});
	}, [table]);

	return (
		<Dialog
			className="md:w-[440px]"
			description="The pasted cells need more rows than the table has"
			onOpenChange={onOpenChange}
			open={pasteDialog.open}
			title="Add rows to paste"
		>
			<div className="flex flex-col gap-4 p-5" data-grid-popover="">
				<div className="flex flex-col gap-1">
					<h2 className="m-0 font-medium text-base">Add rows to paste?</h2>
					<p className="m-0 text-muted-foreground text-sm">
						The paste needs {pasteDialog.rowsNeeded} more row
						{pasteDialog.rowsNeeded === 1 ? "" : "s"}.
					</p>
				</div>
				<div className="flex flex-col gap-3 py-1">
					<label className="flex cursor-pointer items-start gap-3">
						<RadioItem
							defaultChecked
							name="expand-option"
							ref={expandRadioRef}
							value="expand"
						/>
						<div className="flex flex-col gap-1">
							<span className="font-medium text-sm leading-none">
								Create new rows
							</span>
							<span className="text-muted-foreground text-sm">
								Pastes everything
							</span>
						</div>
					</label>
					<label className="flex cursor-pointer items-start gap-3">
						<RadioItem name="expand-option" value="no-expand" />
						<div className="flex flex-col gap-1">
							<span className="font-medium text-sm leading-none">
								Keep current rows
							</span>
							<span className="text-muted-foreground text-sm">
								Pastes only what fits
							</span>
						</div>
					</label>
				</div>
				<div className="flex justify-end gap-2">
					<Button onClick={onCancel} variant="outline">
						Cancel
					</Button>
					<Button onClick={onContinue}>Paste</Button>
				</div>
			</div>
		</Dialog>
	);
}

function RadioItem({ className, ...props }: React.ComponentProps<"input">) {
	return (
		<input
			className={cn(
				"relative size-4 shrink-0 appearance-none rounded-full border border-input bg-background shadow-xs outline-none transition-[color,box-shadow]",
				"text-primary focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
				"disabled:cursor-not-allowed disabled:opacity-50",
				"checked:before:absolute checked:before:inset-s-1/2 checked:before:top-1/2 checked:before:size-2 checked:before:-translate-x-1/2 checked:before:-translate-y-1/2 checked:before:rounded-full checked:before:bg-primary checked:before:content-['']",
				"dark:bg-input/30",
				className
			)}
			type="radio"
			{...props}
		/>
	);
}
