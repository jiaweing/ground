"use client";

import type { JsonValue, Props } from "@ground/core/files/front-matter";
import {
	type DatabaseSchema,
	databaseSchemaSchema,
	type PropertyDef,
} from "@ground/core/model/database";
import { newId } from "@ground/core/model/ids";
import { applyView } from "@ground/core/model/query";
import {
	type FilterGroup,
	isFilterGroup,
	normalizeView,
	type Sort,
	type View,
	type ViewType,
	viewsOf,
	viewToFrontMatter,
} from "@ground/core/model/view";
import { Button } from "@ground/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import {
	CalendarDays,
	List,
	MoreHorizontal,
	Plus,
	SquareKanban,
	Table2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DatabaseBoard } from "@/components/database-board";
import { DatabaseList } from "@/components/database-list";
import { FilterMenu, RuleChips, SortMenu } from "@/components/database-rules";
import { DatabaseTable, type RowEdit } from "@/components/database-table";
import { canGroupBy, rowValue } from "@/lib/database-values";
import {
	createPage,
	type DatabaseRow,
	readRows,
	renameRow,
	restorePage,
	setRowValues,
	trashPage,
} from "@/lib/pages";
import type { Workspace } from "@/lib/workspace";

/**
 * A database note's rows and views (docs/format.md, Databases; docs/design/
 * app-ui.md, Databases). The views come from the note's front matter: a view
 * bar switches between them, and filters, sorts, grouping and new views are
 * written back there. Rows are the child notes: edits write their front
 * matter, a new title renames the note, new rows are new notes.
 */

/** The open view in the address, `?view=`, so Back, Forward and reload keep it. */
const VIEW_PARAM = "view";

const viewInUrl = (): string | null =>
	typeof window === "undefined"
		? null
		: new URLSearchParams(window.location.search).get(VIEW_PARAM);

/** How long view edits wait before they are written to the note. */
const SAVE_DELAY = 400;

const VIEW_ICON: Record<ViewType, typeof Table2> = {
	board: SquareKanban,
	calendar: CalendarDays,
	list: List,
	table: Table2,
};

const VIEW_NAME: Record<ViewType, string> = {
	board: "Board",
	calendar: "Calendar",
	list: "List",
	table: "Table",
};

/** The view a database without views shows; written once it changes. */
const DEFAULT_VIEW = normalizeView({ name: "All", type: "table" }, "all");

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

/** A name not used by another view: "Board", then "Board 2". */
const freshName = (views: View[], base: string): string => {
	const taken = new Set(views.map((view) => view.name.toLowerCase()));
	let name = base;
	for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
		name = `${base} ${n}`;
	}
	return name;
};

/** The property a board groups by: its own, else the first status or select. */
const groupPropertyOf = (
	schema: DatabaseSchema,
	view: View
): PropertyDef | null => {
	const own = schema.properties.find((p) => p.id === view.groupBy);
	if (own && canGroupBy(own)) {
		return own;
	}
	return (
		schema.properties.find((p) => p.type === "status") ??
		schema.properties.find(canGroupBy) ??
		null
	);
};

/** Values a new row takes so it shows in the view: each "is" rule of an all-rules filter. */
const valuesForView = (schema: DatabaseSchema, view: View): Props => {
	const values: Props = {};
	if (view.filter?.op !== "and") {
		return values;
	}
	for (const node of view.filter.conditions) {
		const property = isFilterGroup(node)
			? undefined
			: schema.properties.find((p) => p.id === node.property);
		if (
			property &&
			property.type !== "title" &&
			!isFilterGroup(node) &&
			node.operator === "equals" &&
			node.value !== undefined
		) {
			values[property.name] = node.value;
		}
	}
	return values;
};

const withValues = (row: DatabaseRow, changes: Props): DatabaseRow => {
	const values: Props = { ...row.values };
	for (const [name, value] of Object.entries(changes)) {
		if (value === null || value === "") {
			delete values[name];
		} else {
			values[name] = value;
		}
	}
	return { ...row, values };
};

function ViewTabs({
	active,
	onAdd,
	onPick,
	schema,
	views,
}: {
	active: View;
	onAdd: (type: ViewType) => void;
	onPick: (id: string) => void;
	schema: DatabaseSchema;
	views: View[];
}) {
	const canBoard = schema.properties.some(canGroupBy);
	const strip = useRef<HTMLDivElement>(null);
	// On a narrow screen the tabs scroll sideways: keep the open view in sight.
	useEffect(() => {
		const box = strip.current;
		const tab = box?.querySelector<HTMLElement>(
			`[data-view-tab="${CSS.escape(active.id)}"]`
		);
		if (!(box && tab)) {
			return;
		}
		const left = tab.offsetLeft;
		const right = left + tab.offsetWidth;
		if (left < box.scrollLeft) {
			box.scrollLeft = left;
		} else if (right > box.scrollLeft + box.clientWidth) {
			box.scrollLeft = right - box.clientWidth;
		}
	}, [active.id]);
	return (
		<div
			className="relative flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
			ref={strip}
		>
			{views.map((view) => {
				const Icon = VIEW_ICON[view.type];
				const current = view.id === active.id;
				return (
					<button
						aria-current={current ? "page" : undefined}
						className={cn(
							"flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-muted-foreground text-sm outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted",
							current && "bg-accent font-medium text-foreground"
						)}
						data-view-tab={view.id}
						key={view.id}
						onClick={() => onPick(view.id)}
						type="button"
					>
						<Icon aria-hidden className="size-4" />
						{view.name}
					</button>
				);
			})}
			<DropdownMenu>
				<DropdownMenuTrigger
					aria-label="Add a view"
					className="flex size-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted data-popup-open:bg-muted"
				>
					<Plus className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent className="w-44">
					{(["table", "board", "list"] as const)
						.filter((type) => type !== "board" || canBoard)
						.map((type) => {
							const Icon = VIEW_ICON[type];
							return (
								<DropdownMenuItem key={type} onClick={() => onAdd(type)}>
									<Icon />
									{VIEW_NAME[type]}
								</DropdownMenuItem>
							);
						})}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

function ViewMenu({
	onChange,
	onDelete,
	onDuplicate,
	schema,
	view,
	views,
}: {
	onChange: (patch: Partial<View>) => void;
	onDelete: () => void;
	onDuplicate: () => void;
	schema: DatabaseSchema;
	view: View;
	views: View[];
}) {
	const groupable = schema.properties.filter(canGroupBy);
	const groupBy = groupPropertyOf(schema, view);
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				aria-label="View options"
				className="flex size-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted data-popup-open:bg-muted"
			>
				<MoreHorizontal className="size-4" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52">
				{view.type === "board" && groupable.length > 1 ? (
					<DropdownMenuSub>
						<DropdownMenuSubTrigger>Group by</DropdownMenuSubTrigger>
						<DropdownMenuSubContent className="w-52">
							<DropdownMenuRadioGroup
								onValueChange={(id: string) => onChange({ groupBy: id })}
								value={groupBy?.id ?? ""}
							>
								{groupable.map((property) => (
									<DropdownMenuRadioItem key={property.id} value={property.id}>
										{property.name}
									</DropdownMenuRadioItem>
								))}
							</DropdownMenuRadioGroup>
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				) : null}
				<DropdownMenuSub>
					<DropdownMenuSubTrigger>Show as</DropdownMenuSubTrigger>
					<DropdownMenuSubContent className="w-44">
						<DropdownMenuRadioGroup
							onValueChange={(type: ViewType) =>
								onChange(
									type === "board" && !view.groupBy
										? { groupBy: groupable[0]?.id ?? null, type }
										: { type }
								)
							}
							value={view.type}
						>
							{(["table", "board", "list"] as const)
								.filter((type) => type !== "board" || groupable.length > 0)
								.map((type) => (
									<DropdownMenuRadioItem key={type} value={type}>
										{VIEW_NAME[type]}
									</DropdownMenuRadioItem>
								))}
						</DropdownMenuRadioGroup>
					</DropdownMenuSubContent>
				</DropdownMenuSub>
				<DropdownMenuItem onClick={onDuplicate}>
					Duplicate view
				</DropdownMenuItem>
				{views.length > 1 ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuItem onClick={onDelete} variant="destructive">
							Delete view
						</DropdownMenuItem>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function DatabaseView({
	onChanged,
	onOpenRow,
	onViewsChange,
	path,
	schema,
	views: savedViews,
	workspace,
}: {
	/** After rows are added, renamed or trashed, so the sidebar can catch up. */
	onChanged: () => void;
	onOpenRow: (path: string) => void;
	/** Writes the views to the database note's front matter. */
	onViewsChange: (views: View[]) => void;
	path: string;
	schema: DatabaseSchema;
	views: View[];
	workspace: Workspace;
}) {
	const [rows, setRows] = useState<DatabaseRow[] | null>(null);
	const [views, setViews] = useState<View[]>(() =>
		savedViews.length > 0 ? savedViews : [DEFAULT_VIEW]
	);
	const [activeId, setActiveId] = useState<string | null>(viewInUrl);
	const [open, setOpen] = useState<"filter" | "sort" | null>(null);

	// The note changed outside this view (another device, a reload): take its views.
	const written = useRef(JSON.stringify(savedViews));
	const savedJson = JSON.stringify(savedViews);
	useEffect(() => {
		if (savedJson !== written.current) {
			written.current = savedJson;
			const next = JSON.parse(savedJson) as View[];
			setViews(next.length > 0 ? next : [DEFAULT_VIEW]);
		}
	}, [savedJson]);

	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const pending = useRef<View[] | null>(null);
	const writeViews = useRef(onViewsChange);
	useEffect(() => {
		writeViews.current = onViewsChange;
	});
	const flush = useCallback(() => {
		if (timer.current) {
			clearTimeout(timer.current);
			timer.current = null;
		}
		if (pending.current) {
			// As the note will read back, so that echo is not taken for news.
			written.current = JSON.stringify(
				viewsOf({ views: pending.current.map(viewToFrontMatter) })
			);
			writeViews.current(pending.current);
			pending.current = null;
		}
	}, []);
	// Leaving the page, reloading or hiding the window writes what is still waiting.
	useEffect(() => {
		const onHide = () => {
			if (document.visibilityState === "hidden") {
				flush();
			}
		};
		window.addEventListener("pagehide", flush);
		document.addEventListener("visibilitychange", onHide);
		return () => {
			window.removeEventListener("pagehide", flush);
			document.removeEventListener("visibilitychange", onHide);
			flush();
		};
	}, [flush]);

	const saveViews = (next: View[]) => {
		setViews(next);
		pending.current = next;
		if (timer.current) {
			clearTimeout(timer.current);
		}
		timer.current = setTimeout(flush, SAVE_DELAY);
	};

	const view =
		views.find((item) => item.id === activeId) ?? views[0] ?? DEFAULT_VIEW;

	const pick = (id: string) => {
		setActiveId(id);
		setOpen(null);
		const url = new URL(window.location.href);
		if (url.searchParams.get(VIEW_PARAM) === id) {
			return;
		}
		url.searchParams.set(VIEW_PARAM, id);
		window.history.pushState(window.history.state, "", url.toString());
	};

	// Back and Forward between views of this database.
	useEffect(() => {
		const onPopState = () => {
			setActiveId(viewInUrl());
			setOpen(null);
		};
		window.addEventListener("popstate", onPopState);
		return () => window.removeEventListener("popstate", onPopState);
	}, []);

	const changeView = (patch: Partial<View>) =>
		saveViews(
			views.map((item) => (item.id === view.id ? { ...item, ...patch } : item))
		);

	const addView = (type: ViewType) => {
		const groupBy =
			type === "board" ? (groupPropertyOf(schema, view)?.id ?? null) : null;
		const made = normalizeView(
			{ groupBy, name: freshName(views, VIEW_NAME[type]), type },
			newId()
		);
		saveViews([...views, made]);
		pick(made.id);
	};

	const duplicate = () => {
		const copy = {
			...view,
			id: newId(),
			name: freshName(views, `${view.name} copy`),
		};
		const at = views.findIndex((item) => item.id === view.id);
		saveViews([...views.slice(0, at + 1), copy, ...views.slice(at + 1)]);
		pick(copy.id);
	};

	const remove = () => {
		const next = views.filter((item) => item.id !== view.id);
		saveViews(next);
		if (next[0]) {
			pick(next[0].id);
		}
	};

	const reload = useCallback(
		() =>
			readRows(workspace, path).then(
				(read) => setRows(read),
				() => setRows([])
			),
		[workspace, path]
	);

	useEffect(() => {
		reload();
	}, [reload]);

	/** Where each trashed row went, so Undo in the grid can put it back. */
	const trashed = useRef(new Map<string, string>());

	const trash = useCallback(
		async (paths: string[]) => {
			setRows(
				(list) => list?.filter((row) => !paths.includes(row.path)) ?? null
			);
			try {
				for (const rowPath of paths) {
					// biome-ignore lint/performance/noAwaitInLoops: each move reads the trash folder the one before wrote
					trashed.current.set(rowPath, await trashPage(workspace, rowPath));
				}
			} catch {
				toast.error("The row could not be moved to the trash.");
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

	const edit = useCallback(
		async (edits: RowEdit[]) => {
			setRows(
				(list) =>
					list?.map((row) => {
						const change = edits.find((item) => item.path === row.path);
						if (!change) {
							return row;
						}
						const next = withValues(row, change.values);
						return change.title === undefined
							? next
							: { ...next, title: change.title };
					}) ?? null
			);
			const renames = edits.filter((item) => item.title !== undefined);
			try {
				await Promise.all(
					edits
						.filter((item) => Object.keys(item.values).length > 0)
						.map((item) => setRowValues(workspace, item.path, item.values))
				);
				// A rename moves the file, so it runs after the values are written.
				for (const item of renames) {
					// biome-ignore lint/performance/noAwaitInLoops: two renames in one folder must not pick the same name
					await renameRow(workspace, item.path, item.title ?? "");
				}
			} catch {
				toast.error("The change could not be saved to the folder.");
			}
			if (renames.length > 0) {
				await reload();
				onChanged();
			}
		},
		[workspace, reload, onChanged]
	);

	const create = useCallback(
		async (values: Props): Promise<DatabaseRow> => {
			// Rows are listed by their folder, not linked from the database note's text.
			const made = await createPage(
				workspace,
				{ kind: "page", path },
				undefined,
				false
			);
			if (Object.keys(values).length > 0) {
				await setRowValues(workspace, made.path, values);
			}
			const row: DatabaseRow = { path: made.path, title: made.title, values };
			setRows((list) => [...(list ?? []), row]);
			onChanged();
			return row;
		},
		[workspace, path, onChanged]
	);

	const newRow = (extra: Props = {}) =>
		create({ ...valuesForView(schema, view), ...extra }).then(
			(row) => onOpenRow(row.path),
			() => toast.error("The row could not be added to the folder.")
		);

	const onSortsChange = useCallback(
		(sorts: Sort[]) => {
			setViews((list) => {
				const next = list.map((item) =>
					item.id === view.id ? { ...item, sorts } : item
				);
				pending.current = next;
				if (timer.current) {
					clearTimeout(timer.current);
				}
				timer.current = setTimeout(flush, SAVE_DELAY);
				return next;
			});
		},
		[view.id, flush]
	);

	if (!rows) {
		return null;
	}

	const groupBy = view.type === "board" ? groupPropertyOf(schema, view) : null;
	const table = view.type === "table" || (view.type === "board" && !groupBy);
	// The table sorts in the grid; the other views sort here, a calendar
	// shown as a list by its date.
	const byDate: Sort[] =
		view.type === "calendar" && view.dateProperty && view.sorts.length === 0
			? [{ direction: "asc", property: view.dateProperty }]
			: view.sorts;
	const shown = applyView(
		rows,
		schema,
		{ filter: view.filter, sorts: table ? [] : byDate },
		rowValue
	);

	return (
		<div className="mb-2 flex flex-col">
			<div className="flex h-9 items-center gap-1">
				<ViewTabs
					active={view}
					onAdd={addView}
					onPick={pick}
					schema={schema}
					views={views}
				/>
				<FilterMenu
					onChange={(filter: FilterGroup | null) => changeView({ filter })}
					onOpenChange={(next) => setOpen(next ? "filter" : null)}
					open={open === "filter"}
					schema={schema}
					view={view}
				/>
				<SortMenu
					onChange={(sorts) => changeView({ sorts })}
					onOpenChange={(next) => setOpen(next ? "sort" : null)}
					open={open === "sort"}
					schema={schema}
					view={view}
				/>
				<ViewMenu
					onChange={changeView}
					onDelete={remove}
					onDuplicate={duplicate}
					schema={schema}
					view={view}
					views={views}
				/>
				<Button className="ml-1 h-7 px-2.5" onClick={() => newRow()} size="sm">
					New
				</Button>
			</div>
			<div className="pt-1.5">
				<RuleChips
					onOpenFilter={() => setOpen("filter")}
					onOpenSort={() => setOpen("sort")}
					schema={schema}
					view={view}
				/>
			</div>
			{table ? (
				<DatabaseTable
					key={view.id}
					onCreate={() => create(valuesForView(schema, view))}
					onEdit={edit}
					onOpenRow={onOpenRow}
					onRestore={restore}
					onSortsChange={onSortsChange}
					onTrash={trash}
					rows={shown}
					schema={schema}
					storageKey={`ground:grid-view:${workspace.id}:${path}:${view.id}`}
					view={view}
				/>
			) : null}
			{groupBy && !table ? (
				<DatabaseBoard
					groupBy={groupBy}
					onCreate={(value) =>
						newRow(value === null ? {} : { [groupBy.name]: value })
					}
					onMove={(rowPath, value) =>
						edit([{ path: rowPath, values: { [groupBy.name]: value } }])
					}
					onOpenRow={onOpenRow}
					onTrash={(rowPath) => trash([rowPath])}
					rows={shown}
					schema={schema}
					view={view}
				/>
			) : null}
			{view.type === "list" || view.type === "calendar" ? (
				<DatabaseList
					onCreate={() => newRow()}
					onOpenRow={onOpenRow}
					rows={shown}
					schema={schema}
					view={view}
				/>
			) : null}
		</div>
	);
}
