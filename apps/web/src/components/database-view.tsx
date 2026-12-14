"use client";

import type { JsonValue, Props } from "@ground/core/files/front-matter";
import {
	type DatabaseSchema,
	databaseSchemaSchema,
	type PropertyDef,
} from "@ground/core/model/database";
import { DropdownMenuItem } from "@ground/ui/components/dropdown-menu";
import type { ColumnDef, TableState } from "@tanstack/react-table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DataGrid } from "@/components/data-grid/data-grid";
import { getDataGridActionsColumn } from "@/components/data-grid/data-grid-actions-column";
import { useDataGrid } from "@/hooks/use-data-grid";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import type { DataGridColumnMeta } from "@/lib/data-grid-types";
import {
	createPage,
	type DatabaseRow,
	readRows,
	renameRow,
	restorePage,
	setRowValues,
	trashPage,
	type Workspace,
} from "@/lib/workspace";

/**
 * A database note's rows as a grid (docs/format.md, Databases). Each row is a
 * child note: editing a cell writes that note's front matter, editing the
 * title renames it, and new rows are new notes.
 */

type GridRow = Record<string, unknown> & { path: string };

const GRID_HEIGHT = 520;

/** The schema in a database note's front matter, or null when it does not parse. */
export const databaseSchemaOf = (
	raw: JsonValue | null
): DatabaseSchema | null => {
	if (raw === null) {
		return null;
	}
	const parsed = databaseSchemaSchema.safeParse(raw);
	return parsed.success ? parsed.data : null;
};

const optionsOf = (def: PropertyDef) =>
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
			return { label, options: optionsOf(def), variant: "select" };
		case "multi-select":
			return { label, options: optionsOf(def), variant: "multi-select" };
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

/** How a grid is shown, kept per database so a reload, Back or Forward keeps it. */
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

const viewKey = (workspace: Workspace, path: string) =>
	`ground:grid-view:${workspace.local ? workspace.label : ""}:${path}`;

const readView = (key: string): Partial<GridView> => {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
		return saved && typeof saved === "object" && !Array.isArray(saved)
			? (saved as Partial<GridView>)
			: {};
	} catch {
		return {};
	}
};

const gridRow = (schema: DatabaseSchema, row: DatabaseRow): GridRow => {
	const cells: GridRow = { path: row.path };
	for (const def of schema.properties) {
		cells[def.id] =
			def.type === "title" ? row.title : cellOf(def, row.values[def.name]);
	}
	return cells;
};

export function DatabaseView({
	onChanged,
	onOpenRow,
	path,
	schema,
	workspace,
}: {
	/** After rows are added, renamed or trashed, so the sidebar can catch up. */
	onChanged: () => void;
	onOpenRow: (path: string) => void;
	path: string;
	schema: DatabaseSchema;
	workspace: Workspace;
}) {
	const [rows, setRows] = useState<GridRow[] | null>(null);

	const reload = useCallback(
		() =>
			readRows(workspace, path).then(
				(read) => setRows(read.map((row) => gridRow(schema, row))),
				() => setRows([])
			),
		[workspace, path, schema]
	);

	useEffect(() => {
		reload();
	}, [reload]);

	/** Where each trashed row went, so Undo in the grid can put it back. */
	const trashed = useRef(new Map<string, string>());

	const trash = useCallback(
		async (paths: string[]) => {
			for (const rowPath of paths) {
				// biome-ignore lint/performance/noAwaitInLoops: each move reads the trash folder the one before wrote
				trashed.current.set(rowPath, await trashPage(workspace, rowPath));
			}
			await reload();
			onChanged();
		},
		[workspace, reload, onChanged]
	);

	const restore = useCallback(
		async (paths: string[]) => {
			for (const rowPath of paths) {
				const from = trashed.current.get(rowPath);
				if (from) {
					trashed.current.delete(rowPath);
					// biome-ignore lint/performance/noAwaitInLoops: rows going back to one folder must not pick the same name
					await restorePage(workspace, from);
				}
			}
			await reload();
			onChanged();
		},
		[workspace, reload, onChanged]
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
							onClick={() => trash([row.original.path])}
							variant="destructive"
						>
							Move to trash
						</DropdownMenuItem>
					</>
				),
			}),
		],
		[schema, onOpenRow, trash]
	);

	const write = useCallback(
		async (
			next: GridRow[],
			changes: { columnId: string; newValue: unknown; rowId: string }[]
		) => {
			setRows(next);
			const byId = new Map(schema.properties.map((def) => [def.id, def]));
			const values = new Map<string, Props>();
			const renames: [string, string][] = [];
			for (const change of changes) {
				const def = byId.get(change.columnId);
				if (!def) {
					continue;
				}
				if (def.type === "title") {
					renames.push([change.rowId, String(change.newValue ?? "")]);
				} else if (def.type !== "relation") {
					const row = values.get(change.rowId) ?? {};
					row[def.name] = frontMatterValue(def, change.newValue);
					values.set(change.rowId, row);
				}
			}
			try {
				await Promise.all(
					[...values].map(([rowPath, props]) =>
						setRowValues(workspace, rowPath, props)
					)
				);
				// A rename moves the file, so it runs after the values are written.
				for (const [rowPath, title] of renames) {
					// biome-ignore lint/performance/noAwaitInLoops: two renames in one folder must not pick the same name
					await renameRow(workspace, rowPath, title);
				}
			} catch {
				toast.error("The change could not be saved to the folder.");
			}
			if (renames.length > 0) {
				await reload();
				onChanged();
			}
		},
		[schema, workspace, reload, onChanged]
	);

	const savedView = viewKey(workspace, path);
	// Read once: the grid takes its first view when it is made.
	const [initialState] = useState(() => readView(savedView));

	const { table, ...gridProps } = useDataGrid<GridRow>({
		columns,
		createRow: async () => {
			const made = await createPage(workspace, { kind: "page", path });
			onChanged();
			return gridRow(schema, {
				path: made.path,
				title: made.title,
				values: {},
			});
		},
		data: rows ?? [],
		enableRowDeletion: true,
		enableSearch: true,
		getRowId: (row) => row.path,
		initialState,
		onDataChange: (next, details) => {
			if (details.removedRows.length > 0) {
				setRows(next);
				trash(details.removedRows.map((row) => row.path));
				return;
			}
			// Undo of a delete (or redo of an add) brings rows back from the trash.
			const undone = details.reason === "undo" || details.reason === "redo";
			if (undone && details.addedRows.length > 0) {
				restore(details.addedRows.map((row) => row.path));
				return;
			}
			if (details.changes.length > 0) {
				write(next, details.changes);
				return;
			}
			setRows(next);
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
	useEffect(() => {
		const view: GridView = {
			columnFilters,
			columnOrder,
			columnPinning,
			columnSizing,
			columnVisibility,
			rowHeight,
			sorting,
		};
		try {
			localStorage.setItem(savedView, JSON.stringify(view));
		} catch {
			// Storage full or blocked: the view is only kept for this visit.
		}
	}, [
		savedView,
		columnFilters,
		columnOrder,
		columnPinning,
		columnSizing,
		columnVisibility,
		rowHeight,
		sorting,
	]);

	if (!rows) {
		return null;
	}
	return (
		<div className="mb-6">
			<DataGrid
				aria-label="Database rows"
				height={GRID_HEIGHT}
				table={table}
				{...gridProps}
			/>
		</div>
	);
}
