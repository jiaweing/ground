"use client";

import type { PropertyDef } from "@ground/core/model/database";
import { Input } from "@ground/ui/components/input";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@ground/ui/components/popover";
import { cn } from "@ground/ui/lib/utils";
import { DOT_COLOR, optionColor, rowValue } from "@/lib/database-values";
import type { DatabaseRow } from "@/lib/pages";
import { dayOf } from "@/lib/view-dates";

/** What the calendar and the timeline share. */

/** The button of a header: previous, next, today. */
export const HEAD_BUTTON =
	"flex h-8 shrink-0 items-center justify-center whitespace-nowrap rounded-xl px-2 text-muted-foreground text-sm outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted data-popup-open:bg-muted";

/** The dot of a row's status before its title; nothing without a status. */
export function StatusDot({
	className,
	row,
	status,
}: {
	className?: string;
	row: DatabaseRow;
	status: PropertyDef | null;
}) {
	const value = status ? rowValue(row, status) : null;
	return status && typeof value === "string" && value ? (
		<span
			aria-hidden
			className={cn(
				"size-1.5 shrink-0 rounded-full",
				DOT_COLOR[optionColor(status, value)],
				className
			)}
		/>
	) : null;
}

/** Rows that have no date yet, each with a field to give it one. */
export function UndatedRows({
	onOpenRow,
	onSetDate,
	rows,
}: {
	onOpenRow: (path: string) => void;
	onSetDate: (path: string, value: string) => void;
	rows: DatabaseRow[];
}) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<Popover>
			<PopoverTrigger className={HEAD_BUTTON}>
				{rows.length} without a date
			</PopoverTrigger>
			<PopoverContent align="end" className="max-h-96 w-80 gap-2 overflow-auto">
				<PopoverTitle className="text-sm">Without a date</PopoverTitle>
				<ul className="flex flex-col gap-1">
					{rows.map((row) => (
						<li className="flex items-center gap-2" key={row.path}>
							<button
								className="min-w-0 flex-1 truncate rounded-lg px-1.5 py-1 text-left outline-none hover:bg-muted focus-visible:bg-muted"
								onClick={() => onOpenRow(row.path)}
								type="button"
							>
								{row.title}
							</button>
							<Input
								aria-label={`Date of ${row.title}`}
								className="h-8 w-36"
								onChange={(event) => {
									// A year half typed is a date too: 0002-01-01.
									const { value } = event.target;
									if ((dayOf(value) ?? -1) > 0) {
										onSetDate(row.path, value);
									}
								}}
								type="date"
							/>
						</li>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}
