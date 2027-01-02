"use client";

import { Button } from "@ground/ui/components/button";
import { Calendar } from "@ground/ui/components/calendar";
import { Input } from "@ground/ui/components/input";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@ground/ui/components/popover";
import { cn } from "@ground/ui/lib/utils";
import { CalendarDays } from "lucide-react";
import { type KeyboardEvent, useId, useState } from "react";
import { dateHint, typedDay } from "@/lib/typed-dates";
import {
	dayKey,
	dayOf,
	localDate,
	localDay,
	shortDay,
	today,
	weekStart,
} from "@/lib/view-dates";

/** The order this reader writes a date in. */
const HINT = dateHint();

/**
 * A date field: a button with the date that opens a calendar, with a line on
 * top to type the date instead. A bottom drawer on phones, like every popover.
 *
 * `value` is `YYYY-MM-DD`, or "" for none, and so is what `onChange` gets. A day
 * in the calendar sets it at once. A typed date is set on Enter, or when the
 * calendar is left any other way than with Esc.
 */
export function DatePicker({
	className,
	label,
	onChange,
	value,
}: {
	className?: string;
	label: string;
	onChange: (value: string) => void;
	value: string;
}) {
	const [open, setOpen] = useState(false);
	const [text, setText] = useState("");
	const [month, setMonth] = useState<Date>();
	const [refused, setRefused] = useState(false);
	const problem = useId();
	const saved = dayOf(value);
	const typed = typedDay(text, HINT);
	const readable = typed !== null || text.trim() === "";

	const finish = (day: number | null) => {
		setOpen(false);
		if (day !== saved) {
			onChange(day === null ? "" : dayKey(day));
		}
	};
	const onOpenChange = (next: boolean, { reason }: { reason: string }) => {
		if (next) {
			setText(saved === null ? "" : shortDay(saved));
			setMonth(localDate(saved ?? today()));
			setRefused(false);
			setOpen(true);
		} else if (readable && reason !== "escape-key") {
			finish(typed);
		} else {
			setOpen(false);
		}
	};
	const onType = (next: string) => {
		setText(next);
		setRefused(false);
		const day = typedDay(next, HINT);
		if (day !== null) {
			setMonth(localDate(day));
		}
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Enter" || event.nativeEvent.isComposing) {
			return;
		}
		event.preventDefault();
		if (readable) {
			finish(typed);
		} else {
			setRefused(true);
		}
	};

	return (
		<Popover onOpenChange={onOpenChange} open={open}>
			<PopoverTrigger
				className={cn(
					"tap-h flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-3xl bg-muted pr-2.5 pl-3 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:bg-accent data-popup-open:bg-accent",
					className
				)}
			>
				<span className="sr-only">{label}</span>
				<span
					className={cn("truncate", saved === null && "text-muted-foreground")}
				>
					{saved === null ? "Pick a date" : shortDay(saved)}
				</span>
				<CalendarDays className="size-4 shrink-0 text-muted-foreground" />
			</PopoverTrigger>
			<PopoverContent align="end" className="w-64 gap-2">
				<PopoverTitle className="truncate text-sm">{label}</PopoverTitle>
				<div className="flex items-center gap-1.5">
					<Input
						aria-describedby={refused ? problem : undefined}
						aria-invalid={refused}
						aria-label="Type a date"
						autoComplete="off"
						className="h-8"
						enterKeyHint="done"
						onChange={(event) => onType(event.target.value)}
						onKeyDown={onKeyDown}
						placeholder={HINT}
						value={text}
					/>
					{saved === null ? null : (
						<Button onClick={() => finish(null)} size="sm" variant="ghost">
							Clear
						</Button>
					)}
				</div>
				{refused ? (
					<p className="text-destructive text-xs" id={problem} role="alert">
						Type a date like {shortDay(today())}.
					</p>
				) : null}
				<Calendar
					className="mx-auto p-0 max-md:[--cell-size:--spacing(10)]"
					classNames={{ week: "mt-1 flex w-full" }}
					mode="single"
					month={month}
					onMonthChange={setMonth}
					onSelect={(date: Date) => finish(localDay(date))}
					required
					selected={typed === null ? undefined : localDate(typed)}
					weekStartsOn={weekStart() as 0 | 1 | 2 | 3 | 4 | 5 | 6}
				/>
			</PopoverContent>
		</Popover>
	);
}
