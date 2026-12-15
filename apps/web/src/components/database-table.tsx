"use client";

import type { JsonValue, Props } from "@ground/core/files/front-matter";
import type { DatabaseSchema, PropertyDef } from "@ground/core/model/database";
import type { Sort, View } from "@ground/core/model/view";
import { DropdownMenuItem } from "@ground/ui/components/dropdown-menu";
import type {
	ColumnDef,
	SortingState,
	TableState,
} from "@tanstack/react-table";
import { useEffect, useMemo, useRef, useState } from "react";
import { DataGrid } from "@/components/data-grid/data-grid";
import { getDataGridActionsColumn } from "@/components/data-grid/data-grid-actions-column";
import { useDataGrid } from "@/hooks/use-data-grid";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { DataGridColumnMeta } from "@/lib/data-grid-types";
import type { DatabaseRow } from "@/lib/workspace";

/**
 * A table view: the rows as a grid (docs/design/app-ui.md, Table). Editing a
 * cell writes that row note's front matter, editing the title renames it.
 * The view's sorts and the grid's sorting are one setting: sorting by a
 * column header is saved to the view, and the Sort popover sorts the grid.
 */

type GridRow = Record<string, unknown> & { path: string };

/** One edit to a row: new values (null removes a key) and, for the title, a new name. */
export interface RowEdit {
	path: string;
	title?: string;
	values: Props;
}

const GRID_HEIGHT = 520;

const gridOptionsOf = (def: PropertyDef) =>
	"options" in def
		? def.options.map((option) => ({ label: option.name, value: option.name }))
		: [];

const columnMeta = (def: PropertyDef): DataGridColumnMeta => {
	const label = def.name;
	switch (def.type) {
		case "number":
			return { label, variant: "number" };
		case "select":
		case "status":
			return { label, options: gridOptionsOf(def), variant: "select" };
		case "multi-select":
			return { label, options: gridOptionsOf(def), variant: "multi-select" };
		case "date":
			return { label, variant: def.includeTime ? "text" : "date" };
		case "checkbox":
			return { label, variant: "boolean" };
		case "url":
			return { label, variant: "url" };
		default:
			return { label, variant: "text" };
	}
};

/** A front matter value as the grid's cell for that kind of property expects it. */
const cellOf = (def: PropertyDef, value: JsonValue | undefined): unknown => {
	if (value === undefined || value === null) {
		return def.type === "checkbox" ? false : null;
	}
	switch (def.type) {
		case "number":
			return typeof value === "number" ? value : Number(value) || null;
		case "checkbox":
			return value === true || value === "true" || value === "Yes";
		case "multi-select":
			return Array.isArray(value) ? value.map(String) : [String(value)];
		default:
			return Array.isArray(value) ? value.join(", ") : String(value);
	}
};

/** A grid cell as the front matter value to write; null removes the key. */
const frontMatterValue = (def: PropertyDef, cell: unknown): JsonValue => {
	if (cell === null || cell === undefined) {
		return null;
	}
	switch (def.type) {
		case "number":
			return typeof cell === "number" && Number.isFinite(cell) ? cell : null;
		case "checkbox":
			return cell === true;
		case "multi-select":
			return Array.isArray(cell) ? cell.map(String) : [];
		default:
			return String(cell).trim();
	}
};

/** How the grid is shown, kept per view so a reload, Back or Forward keeps it. */
type GridView = Pick<
	TableState<DataGridFeatures>,
	| "columnFilters"
	| "columnOrder"
	| "columnPinning"
	| "columnSizing"
	| "columnVisibility"
	| "rowHeight"
	| "sorting"
>;

const readSaved = (key: string): Partial<GridView> => {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
		return saved && typeof saved === "object" && !Array.isArray(saved)
			? (saved as Partial<GridView>)
			: {};
	} catch {
		return {};
	}
};

const sortingOf = (sorts: Sort[]): SortingState =>
	sorts.map((sort) => ({ desc: sort.direction === "desc", id: sort.property }));

const sortsOf = (sorting: SortingState): Sort[] =>
	sorting.map((item) => ({
		direction: item.desc ? "desc" : "asc",
		property: item.id,
	}));

/** The grid's first state: what was saved for this view, else the view's own columns. */
const initialGrid = (
	schema: DatabaseSchema,
	view: View,
	key: string
): Partial<GridView> => {
	const saved = readSaved(key);
	const shown = new Set(view.properties);
	const columnVisibility =
		view.properties.length > 0
			? Object.fromEntries(
					schema.properties.map((def) => [
						def.id,
						def.type === "title" || shown.has(def.id),
					])
				)
			: {};
	return {
		columnOrder:
			view.properties.length > 0
				? ["title", ...view.properties.filter((id) => id !== "title")]
				: undefined,
		columnSizing: view.widths,
		columnVisibility,
		...saved,
		sorting: sortingOf(view.sorts),
	};
};

const gridRow = (schema: DatabaseSchema, row: DatabaseRow): GridRow => {
	const cells: GridRow = { path: row.path };
	for (const def of schema.properties) {
		cells[def.id] =
			def.type === "title" ? row.title : cellOf(def, row.values[def.name]);
	}
	return cells;
};

export function DatabaseTable({
	onCreate,
	onEdit,
	onOpenRow,
	onRestore,
	onSortsChange,
	onTrash,
	rows,
	schema,
	storageKey,
	view,
}: {
	onCreate: () => Promise<DatabaseRow>;
	onEdit: (edits: RowEdit[]) => void;
	onOpenRow: (path: string) => void;
	onRestore: (paths: string[]) => void;
	onSortsChange: (sorts: Sort[]) => void;
	onTrash: (paths: string[]) => void;
	rows: DatabaseRow[];
	schema: DatabaseSchema;
	storageKey: string;
	view: View;
}) {
	const data = useMemo(
		() => rows.map((row) => gridRow(schema, row)),
		[rows, schema]
	);

	const columns = useMemo<ColumnDef<DataGridFeatures, GridRow>[]>(
		() => [
			...schema.properties.map(
				(def): ColumnDef<DataGridFeatures, GridRow> => ({
					accessorKey: def.id,
					header: def.name,
					id: def.id,
					meta: columnMeta(def),
					minSize: 120,
					size: def.type === "title" ? 240 : 170,
				})
			),
			getDataGridActionsColumn<GridRow>({
				actions: ({ row }) => (
					<>
						<DropdownMenuItem onClick={() => onOpenRow(row.original.path)}>
							Open
						</DropdownMenuItem>
						<DropdownMenuItem
							onClick={() => onTrash([row.original.path])}
							variant="destructive"
						>
							Move to trash
						</DropdownMenuItem>
					</>
				),
			}),
		],
		[schema, onOpenRow, onTrash]
	);

	const edit = (
		changes: { columnId: string; newValue: unknown; rowId: string }[]
	) => {
		const byId = new Map(schema.properties.map((def) => [def.id, def]));
		const edits = new Map<string, RowEdit>();
		for (const change of changes) {
			const def = byId.get(change.columnId);
			if (!def || def.type === "relation") {
				continue;
			}
			const rowEdit = edits.get(change.rowId) ?? {
				path: change.rowId,
				values: {},
			};
			if (def.type === "title") {
				rowEdit.title = String(change.newValue ?? "");
			} else {
				rowEdit.values[def.name] = frontMatterValue(def, change.newValue);
			}
			edits.set(change.rowId, rowEdit);
		}
		if (edits.size > 0) {
			onEdit([...edits.values()]);
		}
	};

	// Read once: the grid takes its first state when it is made.
	const [initialState] = useState(() =>
		initialGrid(schema, view, storageKey)
	);

	const { table, ...gridProps } = useDataGrid<GridRow>({
		columns,
		createRow: async () => gridRow(schema, await onCreate()),
		data,
		enableRowDeletion: true,
		enableSearch: true,
		getRowId: (row) => row.path,
		initialState,
		onDataChange: (_next, details) => {
			if (details.removedRows.length > 0) {
				onTrash(details.removedRows.map((row) => row.path));
				return;
			}
			// Undo of a delete (or redo of an add) brings rows back from the trash.
			const undone = details.reason === "undo" || details.reason === "redo";
			if (undone && details.addedRows.length > 0) {
				onRestore(details.addedRows.map((row) => row.path));
				return;
			}
			if (details.changes.length > 0) {
				edit(details.changes);
			}
		},
	});

	const {
		columnFilters,
		columnOrder,
		columnPinning,
		columnSizing,
		columnVisibility,
		rowHeight,
		sorting,
	} = table.state;

	// The Sort popover changed the view: the grid follows.
	const viewSorting = JSON.stringify(sortingOf(view.sorts));
	useEffect(() => {
		if (JSON.stringify(table.state.sorting) !== viewSorting) {
			table.setSorting(JSON.parse(viewSorting) as SortingState);
		}
	}, [table, viewSorting]);

	// A column header sorted the grid: the view keeps it. Only a change in the
	// grid's own sorting is news here: the view's sorting is read, not watched.
	const viewSortingNow = useRef(viewSorting);
	viewSortingNow.current = viewSorting;
	useEffect(() => {
		if (JSON.stringify(sorting) !== viewSortingNow.current) {
			onSortsChange(sortsOf(sorting));
		}
	}, [sorting, onSortsChange]);

	useEffect(() => {
		const saved: GridView = {
			columnFilters,
			columnOrder,
			columnPinning,
			columnSizing,
			columnVisibility,
			rowHeight,
			sorting,
		};
		try {
			localStorage.setItem(storageKey, JSON.stringify(saved));
		} catch {
			// Storage full or blocked: the layout is only kept for this visit.
		}
	}, [
		storageKey,
		columnFilters,
		columnOrder,
		columnPinning,
		columnSizing,
		columnVisibility,
		rowHeight,
		sorting,
	]);

	return (
		<div className="mb-6 flex flex-col gap-1">
			<DataGrid
				aria-label={`${view.name} rows`}
				height={GRID_HEIGHT}
				table={table}
				{...gridProps}
			/>
			<p className="text-muted-foreground text-xs tabular-nums">
				{rows.length === 1 ? "1 row" : `${rows.length} rows`}
			</p>
		</div>
	);
}
