"use client";

import type {
	DatabaseSchema,
	PropertyDef,
	PropertyValue,
} from "@ground/core/model/database";
import type { View } from "@ground/core/model/view";
import { Button } from "@ground/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import { MoreHorizontal, Plus } from "lucide-react";
import { type DragEvent, useState } from "react";
import { OptionChip, PropertyValueView } from "@/components/database-value";
import { isEmptyValue, optionsOf, rowValue } from "@/lib/database-values";
import type { DatabaseRow } from "@/lib/workspace";

/**
 * A board view (docs/design/app-ui.md, Board): one column per option of a
 * select or status property, rows as cards. Dragging a card to another
 * column, or Move to in its menu, writes the new value to the row's note.
 */

/** A column: an option name, or null for rows with no value. */
interface Column {
	name: string | null;
	rows: DatabaseRow[];
}

const DRAG_TYPE = "application/x-ground-row";

/** Up to three properties a card shows under its title. */
export const shownProperties = (
	schema: DatabaseSchema,
	view: View,
	skip: string | null
): PropertyDef[] => {
	const byId = new Map(schema.properties.map((p) => [p.id, p]));
	const chosen =
		view.properties.length > 0
			? view.properties.flatMap((id) => byId.get(id) ?? [])
			: schema.properties;
	return chosen
		.filter((property) => property.type !== "title" && property.id !== skip)
		.slice(0, 3);
};

const columnsOf = (rows: DatabaseRow[], groupBy: PropertyDef): Column[] => {
	const byName = new Map<string, DatabaseRow[]>();
	const none: DatabaseRow[] = [];
	for (const option of optionsOf(groupBy)) {
		byName.set(option.name, []);
	}
	for (const row of rows) {
		const value = rowValue(row, groupBy);
		const name = Array.isArray(value) ? value[0] : value;
		if (name === null || name === undefined || name === "") {
			none.push(row);
		} else {
			const key = String(name);
			byName.set(key, [...(byName.get(key) ?? []), row]);
		}
	}
	const columns: Column[] = [...byName].map(([name, list]) => ({
		name,
		rows: list,
	}));
	return none.length > 0 ? [{ name: null, rows: none }, ...columns] : columns;
};

function Card({
	columns,
	groupBy,
	onMove,
	onOpen,
	onTrash,
	properties,
	row,
}: {
	columns: Column[];
	groupBy: PropertyDef;
	onMove: (value: string | null) => void;
	onOpen: () => void;
	onTrash: () => void;
	properties: PropertyDef[];
	row: DatabaseRow;
}) {
	const current = rowValue(row, groupBy);
	return (
		// biome-ignore lint/a11y: the card's buttons are the keyboard path; dragging adds to "Move to" in its menu
		<div
			className="group/card relative flex flex-col gap-1.5 rounded-xl bg-background px-3 py-2 transition-colors has-[>button:hover]:bg-background/70"
			draggable
			onDragStart={(event) => {
				event.dataTransfer.setData(DRAG_TYPE, row.path);
				event.dataTransfer.effectAllowed = "move";
			}}
		>
			{/* The whole card opens the row; the menu sits above this button. */}
			<button
				aria-label={`Open ${row.title}`}
				className="absolute inset-0 rounded-xl outline-none focus-visible:bg-foreground/5"
				onClick={onOpen}
				type="button"
			/>
			<span className="pointer-events-none relative pr-7 font-medium text-sm [overflow-wrap:anywhere]">
				{row.title}
			</span>
			{properties.map((property) => (
				<CardValue
					key={property.id}
					property={property}
					value={rowValue(row, property)}
				/>
			))}
			<DropdownMenu>
				<DropdownMenuTrigger
					aria-label={`More for ${row.title}`}
					className="absolute top-1.5 right-1.5 z-1 flex size-6 items-center justify-center rounded-lg text-muted-foreground opacity-0 transition-opacity hover:bg-muted focus-visible:bg-muted focus-visible:opacity-100 group-hover/card:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100"
				>
					<MoreHorizontal className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-52">
					<DropdownMenuItem onClick={onOpen}>Open</DropdownMenuItem>
					<DropdownMenuSub>
						<DropdownMenuSubTrigger>Move to</DropdownMenuSubTrigger>
						<DropdownMenuSubContent className="w-52">
							{columns.map((column) => (
								<DropdownMenuItem
									disabled={column.name === (current ?? null)}
									key={column.name ?? ""}
									onClick={() => onMove(column.name)}
								>
									{column.name ?? `No ${groupBy.name}`}
								</DropdownMenuItem>
							))}
						</DropdownMenuSubContent>
					</DropdownMenuSub>
					<DropdownMenuSeparator />
					<DropdownMenuItem onClick={onTrash} variant="destructive">
						Move to trash
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

function CardValue({
	property,
	value,
}: {
	property: PropertyDef;
	value: PropertyValue;
}) {
	if (isEmptyValue(value)) {
		return null;
	}
	// Links stay clickable; the rest lets a click through to the card.
	return (
		<span
			className={cn(
				"relative flex min-w-0 text-muted-foreground text-xs",
				property.type !== "url" && "pointer-events-none"
			)}
		>
			<PropertyValueView property={property} value={value} />
		</span>
	);
}

export function DatabaseBoard({
	groupBy,
	onCreate,
	onMove,
	onOpenRow,
	onTrash,
	rows,
	schema,
	view,
}: {
	groupBy: PropertyDef;
	onCreate: (value: string | null) => void;
	onMove: (path: string, value: string | null) => void;
	onOpenRow: (path: string) => void;
	onTrash: (path: string) => void;
	rows: DatabaseRow[];
	schema: DatabaseSchema;
	view: View;
}) {
	const [over, setOver] = useState<string | null>(null);
	const columns = columnsOf(rows, groupBy);
	const properties = shownProperties(schema, view, groupBy.id);
	const drop = (event: DragEvent, name: string | null) => {
		event.preventDefault();
		setOver(null);
		const path = event.dataTransfer.getData(DRAG_TYPE);
		const row = rows.find((item) => item.path === path);
		if (row && (rowValue(row, groupBy) ?? null) !== name) {
			onMove(path, name);
		}
	};
	return (
		<div className="-mx-5 md:-mx-24 mb-6 flex snap-x snap-mandatory gap-2 overflow-x-auto px-5 pb-2 md:snap-none md:px-24">
			{columns.map((column) => {
				const key = column.name ?? "\u0000none";
				return (
					// biome-ignore lint/a11y: a drop target; "Move to" in each card's menu does the same by keyboard
					<section
						aria-label={column.name ?? `No ${groupBy.name}`}
						className={cn(
							"flex max-h-[70dvh] w-[85vw] shrink-0 snap-start flex-col gap-2 rounded-2xl bg-muted p-2 transition-colors md:w-68",
							over === key && "bg-brand/12"
						)}
						key={key}
						onDragLeave={() => setOver((at) => (at === key ? null : at))}
						onDragOver={(event) => {
							if (event.dataTransfer.types.includes(DRAG_TYPE)) {
								event.preventDefault();
								setOver(key);
							}
						}}
						onDrop={(event) => drop(event, column.name)}
					>
						<header className="flex items-center gap-2 px-1 pt-0.5">
							{column.name === null ? (
								<span className="text-muted-foreground text-xs">
									No {groupBy.name}
								</span>
							) : (
								<OptionChip name={column.name} property={groupBy} />
							)}
							<span className="text-muted-foreground text-xs tabular-nums">
								{column.rows.length}
							</span>
						</header>
						<div className="flex min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain">
							{column.rows.map((row) => (
								<Card
									columns={columns}
									groupBy={groupBy}
									key={row.path}
									onMove={(value) => onMove(row.path, value)}
									onOpen={() => onOpenRow(row.path)}
									onTrash={() => onTrash(row.path)}
									properties={properties}
									row={row}
								/>
							))}
						</div>
						<Button
							className="justify-start text-muted-foreground"
							onClick={() => onCreate(column.name)}
							size="sm"
							variant="ghost"
						>
							<Plus />
							New
						</Button>
					</section>
				);
			})}
		</div>
	);
}
