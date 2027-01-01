"use client";

import type { DatabaseSchema, PropertyDef } from "@ground/core/model/database";
import { Button } from "@ground/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@ground/ui/components/popover";
import { usePhone } from "@ground/ui/hooks/use-phone-drawer";
import { cn } from "@ground/ui/lib/utils";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import {
	HEAD_BUTTON,
	StatusDot,
	UndatedRows,
} from "@/components/database-dates";
import { rowValue } from "@/lib/database-values";
import type { DatabaseRow } from "@/lib/pages";
import { DRAG_CLASS, useRowDrag } from "@/lib/row-drag";
import { swipeBetween } from "@/lib/swipe-between";
import {
	dateOf,
	dayKey,
	dayName,
	dayOf,
	firstOfMonth,
	monthGrid,
	monthName,
	monthOf,
	onDay,
	shortMonthName,
	today,
	weekdayName,
	weekStart,
} from "@/lib/view-dates";
import { isWhole, useViewPlace } from "@/lib/view-place";

/**
 * A calendar view (docs/design/app-ui.md, Calendar): a month of days with the
 * rows on their date. A row dragged to another day takes that date; a click
 * on an empty day adds a row there. On phones a day shows dots, and the day
 * picked lists its rows under the month.
 */

/** Rows a day shows before "+2 more". */
const MOST = 3;

/** How many days an arrow key with Shift moves a row. */
const STEP: Record<string, number> = {
	ArrowDown: 7,
	ArrowLeft: -1,
	ArrowRight: 1,
	ArrowUp: -7,
};

interface RowProps {
	onKeyMove: (event: KeyboardEvent, row: DatabaseRow) => void;
	onOpenRow: (path: string) => void;
	status: PropertyDef | null;
}

function Chip({
	className,
	onKeyMove,
	onOpenRow,
	row,
	status,
}: RowProps & { className?: string; row: DatabaseRow }) {
	return (
		<button
			className={cn(
				"relative flex h-6 w-full min-w-0 items-center gap-1.5 rounded-lg bg-accent px-1.5 text-left text-xs outline-none transition-colors hover:bg-foreground/10 focus-visible:bg-foreground/10",
				DRAG_CLASS,
				className
			)}
			data-drag-row={row.path}
			onClick={() => onOpenRow(row.path)}
			onKeyDown={(event) => onKeyMove(event, row)}
			title={row.title}
			type="button"
		>
			<StatusDot row={row} status={status} />
			<span className="truncate">{row.title}</span>
		</button>
	);
}

function DayNumber({ day, now }: { day: number; now: number }) {
	return (
		<span
			className={cn(
				"pointer-events-none relative flex h-5 min-w-5 items-center justify-center self-end rounded-full text-muted-foreground text-xs tabular-nums",
				day === now && "bg-brand font-medium text-brand-foreground"
			)}
		>
			{dateOf(day)}
		</span>
	);
}

/** A day on desktop: its rows as chips, and room to add one. */
function Day({
	day,
	inMonth,
	now,
	onCreate,
	rows,
	...row
}: RowProps & {
	day: number;
	inMonth: boolean;
	now: number;
	onCreate: () => void;
	rows: DatabaseRow[];
}) {
	const shown = rows.length > MOST ? rows.slice(0, MOST - 1) : rows;
	const rest = rows.length - shown.length;
	return (
		<div
			className={cn(
				"relative flex min-h-28 min-w-0 flex-col gap-0.5 rounded-xl bg-muted/60 p-1 transition-colors has-[>button[data-add]:hover]:bg-muted data-over:bg-brand/12",
				!inMonth && "opacity-50"
			)}
			data-drop={dayKey(day)}
		>
			<button
				aria-label={`Add a row on ${dayName(day)}`}
				className="absolute inset-0 rounded-xl outline-none focus-visible:bg-foreground/5"
				data-add
				onClick={onCreate}
				type="button"
			/>
			<DayNumber day={day} now={now} />
			{shown.map((item) => (
				<Chip key={item.path} row={item} {...row} />
			))}
			{rest > 0 ? (
				<Popover>
					<PopoverTrigger className="relative h-5 rounded-lg px-1.5 text-left text-muted-foreground text-xs outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent data-popup-open:bg-accent">
						+{rest} more
					</PopoverTrigger>
					<PopoverContent
						align="start"
						className="max-h-80 w-64 gap-2 overflow-auto"
					>
						<PopoverTitle className="text-sm">{dayName(day)}</PopoverTitle>
						<div className="flex flex-col gap-1">
							{rows.map((item) => (
								<Chip className="h-8" key={item.path} row={item} {...row} />
							))}
						</div>
					</PopoverContent>
				</Popover>
			) : null}
		</div>
	);
}

/** A day on a phone: its number and up to three dots. */
function SmallDay({
	day,
	inMonth,
	now,
	onPick,
	picked,
	rows,
	status,
}: {
	day: number;
	inMonth: boolean;
	now: number;
	onPick: () => void;
	picked: boolean;
	rows: DatabaseRow[];
	status: PropertyDef | null;
}) {
	return (
		<button
			aria-label={`${dayName(day)}, ${rows.length === 1 ? "1 row" : `${rows.length} rows`}`}
			aria-pressed={picked}
			className={cn(
				"flex h-13 min-w-0 flex-col items-center gap-1 rounded-xl bg-muted/60 pt-1.5 outline-none transition-colors data-over:bg-brand/12",
				!inMonth && "opacity-50",
				picked && "bg-foreground/15"
			)}
			data-drop={dayKey(day)}
			onClick={onPick}
			type="button"
		>
			<span
				className={cn(
					"flex h-5 min-w-5 items-center justify-center rounded-full text-xs tabular-nums",
					day === now && "bg-brand font-medium text-brand-foreground"
				)}
			>
				{dateOf(day)}
			</span>
			<span className="flex h-1.5 gap-0.5">
				{rows.slice(0, MOST).map((row) => (
					<span className="flex rounded-full bg-foreground/40" key={row.path}>
						<StatusDot row={row} status={status} />
						<span className="not-only:hidden size-1.5 rounded-full only:block" />
					</span>
				))}
			</span>
		</button>
	);
}

/** Each day's rows, and the rows on no day. */
const byDay = (rows: DatabaseRow[], date: PropertyDef) => {
	const days = new Map<number, DatabaseRow[]>();
	const undated: DatabaseRow[] = [];
	for (const row of rows) {
		const day = dayOf(rowValue(row, date));
		if (day === null) {
			undated.push(row);
		} else {
			days.set(day, [...(days.get(day) ?? []), row]);
		}
	}
	return { days, undated };
};

export function DatabaseCalendar({
	date,
	onCreate,
	onOpenRow,
	onSetDate,
	rows,
	schema,
	storageKey,
}: {
	date: PropertyDef;
	/** Adds a row on this day, `YYYY-MM-DD`. */
	onCreate: (day: string) => void;
	onOpenRow: (path: string) => void;
	onSetDate: (path: string, value: string) => void;
	rows: DatabaseRow[];
	schema: DatabaseSchema;
	storageKey: string;
}) {
	const phone = usePhone();
	const now = today();
	const [month, setMonth] = useViewPlace(storageKey, monthOf(now), isWhole);
	const [picked, setPicked] = useState(now);
	const { days, undated } = byDay(rows, date);
	const grid = monthGrid(month, weekStart());
	const status = schema.properties.find((p) => p.type === "status") ?? null;

	const put = (path: string, day: number) => {
		const row = rows.find((item) => item.path === path);
		const value = row ? rowValue(row, date) : null;
		if (row && dayOf(value) !== day) {
			onSetDate(path, onDay(value, day));
		}
	};
	const area = useRowDrag((path, key) => {
		const day = dayOf(key);
		if (day !== null) {
			put(path, day);
			setPicked(day);
		}
	});
	const onKeyMove = (event: KeyboardEvent, row: DatabaseRow) => {
		const step = event.shiftKey ? STEP[event.key] : undefined;
		const day = dayOf(rowValue(row, date));
		if (step === undefined || day === null) {
			return;
		}
		event.preventDefault();
		put(row.path, day + step);
		setMonth(monthOf(day + step));
		// The row is drawn again in its new day: keep the keyboard on it.
		requestAnimationFrame(() =>
			area.current
				?.querySelector<HTMLElement>(
					`[data-drag-row="${CSS.escape(row.path)}"]`
				)
				?.focus()
		);
	};
	const go = (next: number) => {
		setMonth(next);
		setPicked(next === monthOf(now) ? now : firstOfMonth(next));
	};
	const chip = { onKeyMove, onOpenRow, status };
	const list = days.get(picked) ?? [];

	return (
		<div
			className="mb-6 flex flex-col gap-1"
			ref={area}
			{...swipeBetween((step) => go(month + step))}
		>
			<div className="flex h-9 items-center gap-0.5">
				<h2 className="mr-1 min-w-0 truncate pl-1 font-medium text-base">
					{phone ? shortMonthName(month) : monthName(month)}
				</h2>
				<button
					aria-label="Previous month"
					className={HEAD_BUTTON}
					onClick={() => go(month - 1)}
					type="button"
				>
					<ChevronLeft className="size-4" />
				</button>
				<button
					aria-label="Next month"
					className={HEAD_BUTTON}
					onClick={() => go(month + 1)}
					type="button"
				>
					<ChevronRight className="size-4" />
				</button>
				<button
					className={HEAD_BUTTON}
					onClick={() => go(monthOf(now))}
					type="button"
				>
					Today
				</button>
				<span className="flex-1" />
				<UndatedRows
					onOpenRow={onOpenRow}
					onSetDate={onSetDate}
					rows={undated}
				/>
			</div>
			<div className="grid grid-cols-7 gap-0.5" data-month={month}>
				{grid.slice(0, 7).map((day) => (
					<span
						className="pb-0.5 text-center text-muted-foreground text-xs"
						key={day}
					>
						{weekdayName(day)}
					</span>
				))}
				{grid.map((day) => {
					const shared = {
						day,
						inMonth: monthOf(day) === month,
						now,
						rows: days.get(day) ?? [],
					};
					return phone ? (
						<SmallDay
							key={day}
							{...shared}
							onPick={() => setPicked(day)}
							picked={day === picked}
							status={status}
						/>
					) : (
						<Day
							key={day}
							{...shared}
							{...chip}
							onCreate={() => onCreate(dayKey(day))}
						/>
					);
				})}
			</div>
			{phone ? (
				<div className="flex flex-col gap-1 pt-2">
					<h3 className="px-1 text-muted-foreground text-sm">
						{dayName(picked)}
					</h3>
					{list.map((item) => (
						<Chip
							className="h-10 rounded-xl px-3 text-sm"
							key={item.path}
							row={item}
							{...chip}
						/>
					))}
					<Button
						className="justify-start self-start text-muted-foreground"
						onClick={() => onCreate(dayKey(picked))}
						size="sm"
						variant="ghost"
					>
						<Plus />
						New
					</Button>
				</div>
			) : null}
		</div>
	);
}
