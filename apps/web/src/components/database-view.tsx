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
	type TimelineZoom,
	type View,
	type ViewType,
	viewsOf,
	viewToFrontMatter,
} from "@ground/core/model/view";
import { Button } from "@ground/ui/components/button";
import { TabPanes } from "@ground/ui/components/tab-slide";
import { useTabSlide } from "@ground/ui/hooks/use-tab-slide";
import { isPhone } from "@ground/ui/lib/phone";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { DatabaseBoard } from "@/components/database-board";
import { DatabaseCalendar } from "@/components/database-calendar";
import { DatabaseGallery } from "@/components/database-gallery";
import { DatabaseList } from "@/components/database-list";
import { FilterMenu, RuleChips, SortMenu } from "@/components/database-rules";
import { DatabaseTable, type RowEdit } from "@/components/database-table";
import { DatabaseTimeline } from "@/components/database-timeline";
import { VIEW_NAME, ViewMenu, ViewTabs } from "@/components/database-view-bar";
import { rowValue } from "@/lib/database-values";
import {
	createPage,
	type DatabaseRow,
	readRows,
	renameRow,
	restorePage,
	setRowValues,
	trashPage,
} from "@/lib/pages";
import { part, usePart } from "@/lib/parts";
import { placePropertyOf } from "@/lib/places";
import { datePropertyOf, endPropertyOf } from "@/lib/view-dates";
import { groupPropertyOf, setUpView } from "@/lib/view-setup";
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

/** The map brings a megabyte of its own, so it comes with the first map. */
const mapPart = part(() =>
	import("@/components/database-map").then((file) => file.DatabaseMap)
);

interface BodyProps {
	onCreate: (values?: Props) => void;
	onEdit: (edits: RowEdit[]) => void;
	onOpenRow: (path: string) => void;
	/** Gives the view the property it goes by, which this database lacks. */
	onSetUp: () => void;
	onTrash: (path: string) => void;
	onZoom: (zoom: TimelineZoom) => void;
	rows: DatabaseRow[];
	schema: DatabaseSchema;
	storageKey: string;
	view: View;
}

/** A line of text in place of a view, with what can be done about it. */
function ViewNote({
	action,
	children,
	onAction,
}: {
	action: string;
	children: string;
	onAction: () => void;
}) {
	return (
		<div className="mb-6 flex items-center justify-between gap-3 rounded-2xl bg-muted/60 py-3 pr-3 pl-4">
			<p className="text-muted-foreground text-sm">{children}</p>
			<Button onClick={onAction} size="sm" variant="secondary">
				{action}
			</Button>
		</div>
	);
}

function MapBody({
	onCreate,
	onEdit,
	onOpenRow,
	place,
	rows,
	storageKey,
}: Pick<
	BodyProps,
	"onCreate" | "onEdit" | "onOpenRow" | "rows" | "storageKey"
> & { place: PropertyDef }) {
	const { failed, part: DatabaseMap, retry } = usePart(mapPart, true);
	if (failed) {
		return (
			<ViewNote action="Try again" onAction={retry}>
				The map did not load. Check the connection.
			</ViewNote>
		);
	}
	return DatabaseMap ? (
		<DatabaseMap
			onCreate={(value) => onCreate({ [place.name]: value })}
			onOpenRow={onOpenRow}
			onSetPlace={(path, value) =>
				onEdit([{ path, values: { [place.name]: value } }])
			}
			place={place}
			rows={rows}
			storageKey={storageKey}
		/>
	) : null;
}

/** Every view but the table, which keeps its own state for the grid. */
function ViewBody({
	onCreate,
	onEdit,
	onOpenRow,
	onSetUp,
	onTrash,
	onZoom,
	rows,
	schema,
	storageKey,
	view,
}: BodyProps) {
	const { properties } = schema;
	const lacks = (what: string) => (
		<ViewNote action="Add one" onAction={onSetUp}>
			{`This view needs a ${what} property.`}
		</ViewNote>
	);
	switch (view.type) {
		case "board": {
			const groupBy = groupPropertyOf(schema, view);
			return groupBy ? (
				<DatabaseBoard
					groupBy={groupBy}
					onCreate={(value) =>
						onCreate(value === null ? {} : { [groupBy.name]: value })
					}
					onMove={(path, value) =>
						onEdit([{ path, values: { [groupBy.name]: value } }])
					}
					onOpenRow={onOpenRow}
					onTrash={onTrash}
					rows={rows}
					schema={schema}
					view={view}
				/>
			) : (
				lacks("status")
			);
		}
		case "calendar": {
			const date = datePropertyOf(properties, view.dateProperty);
			return date ? (
				<DatabaseCalendar
					date={date}
					onCreate={(day) => onCreate({ [date.name]: day })}
					onOpenRow={onOpenRow}
					onSetDate={(path, value) =>
						onEdit([{ path, values: { [date.name]: value } }])
					}
					rows={rows}
					schema={schema}
					storageKey={storageKey}
				/>
			) : (
				lacks("date")
			);
		}
		case "timeline": {
			const start = datePropertyOf(properties, view.dateProperty);
			return start ? (
				<DatabaseTimeline
					end={endPropertyOf(properties, view.endDateProperty, start)}
					onCreate={(day) => onCreate({ [start.name]: day })}
					onOpenRow={onOpenRow}
					onSetValues={(path, values) => onEdit([{ path, values }])}
					onZoom={onZoom}
					rows={rows}
					schema={schema}
					start={start}
					storageKey={storageKey}
					zoom={view.zoom}
				/>
			) : (
				lacks("date")
			);
		}
		case "map": {
			const place = placePropertyOf(properties, view.placeProperty);
			return place ? (
				<MapBody
					onCreate={onCreate}
					onEdit={onEdit}
					onOpenRow={onOpenRow}
					place={place}
					rows={rows}
					storageKey={storageKey}
				/>
			) : (
				lacks("place")
			);
		}
		case "gallery":
			return (
				<DatabaseGallery
					onCreate={() => onCreate()}
					onOpenRow={onOpenRow}
					onTrash={onTrash}
					rows={rows}
					schema={schema}
					view={view}
				/>
			);
		default:
			return (
				<DatabaseList
					onCreate={() => onCreate()}
					onOpenRow={onOpenRow}
					rows={rows}
					schema={schema}
					view={view}
				/>
			);
	}
}

/** The view's own sorts; the calendar and the timeline go by date without any. */
const sortsFor = (schema: DatabaseSchema, view: View): Sort[] => {
	if (view.type === "table") {
		// The grid sorts by itself.
		return [];
	}
	const date =
		view.type === "calendar" || view.type === "timeline"
			? datePropertyOf(schema.properties, view.dateProperty)
			: null;
	return date && view.sorts.length === 0
		? [{ direction: "asc", property: date.id }]
		: view.sorts;
};

/** Adds a row that shows in the view, and opens it. */
const addRow = (
	create: (values: Props) => Promise<DatabaseRow>,
	schema: DatabaseSchema,
	view: View,
	onOpenRow: (path: string) => void,
	values: Props = {}
) =>
	create({ ...valuesForView(schema, view), ...values }).then(
		(row) => onOpenRow(row.path),
		() => toast.error("The row could not be added to the folder.")
	);

/** One view under its tab: its rules and its rows. */
function ViewPane({
	onCreate,
	onEdit,
	onOpenFilter,
	onOpenRow,
	onOpenSort,
	onRestore,
	onSetUp,
	onSortsChange,
	onTrash,
	onZoom,
	place,
	rows,
	schema,
	view,
}: Omit<BodyProps, "onCreate" | "onTrash" | "storageKey"> & {
	onCreate: (values: Props) => Promise<DatabaseRow>;
	onOpenFilter: () => void;
	onOpenSort: () => void;
	onRestore: (paths: string[]) => void;
	onSortsChange: (id: string, sorts: Sort[]) => void;
	onTrash: (paths: string[]) => void;
	/** What this view keeps in the browser goes by this. */
	place: string;
}) {
	const shown = applyView(
		rows,
		schema,
		{ filter: view.filter, sorts: sortsFor(schema, view) },
		rowValue
	);
	const keepSorts = useCallback(
		(sorts: Sort[]) => onSortsChange(view.id, sorts),
		[onSortsChange, view.id]
	);
	return (
		<>
			<div className="pt-1.5">
				<RuleChips
					onOpenFilter={onOpenFilter}
					onOpenSort={onOpenSort}
					schema={schema}
					view={view}
				/>
			</div>
			{view.type === "table" ? (
				<DatabaseTable
					onCreate={() => onCreate(valuesForView(schema, view))}
					onEdit={onEdit}
					onOpenRow={onOpenRow}
					onRestore={onRestore}
					onSortsChange={keepSorts}
					onTrash={onTrash}
					rows={shown}
					schema={schema}
					storageKey={`ground:grid-view:${place}`}
					view={view}
				/>
			) : (
				<ViewBody
					onCreate={(values) =>
						addRow(onCreate, schema, view, onOpenRow, values)
					}
					onEdit={onEdit}
					onOpenRow={onOpenRow}
					onSetUp={onSetUp}
					onTrash={(rowPath) => onTrash([rowPath])}
					onZoom={onZoom}
					rows={shown}
					schema={schema}
					storageKey={`ground:view-place:${place}:${view.type}`}
					view={view}
				/>
			)}
		</>
	);
}

export function DatabaseView({
	onChanged,
	onOpenRow,
	onViewsChange,
	path,
	schema: savedSchema,
	views: savedViews,
	workspace,
}: {
	/** After rows are added, renamed or trashed, so the sidebar can catch up. */
	onChanged: () => void;
	onOpenRow: (path: string) => void;
	/** Writes the views, and properties added for them, to the database note. */
	onViewsChange: (views: View[], added: PropertyDef[]) => void;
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
	// Properties a new view brought, here until the note reads back with them.
	const [extra, setExtra] = useState<PropertyDef[]>([]);
	const schema = useMemo(() => {
		const known = new Set(savedSchema.properties.map((p) => p.id));
		const fresh = extra.filter((p) => !known.has(p.id));
		return fresh.length > 0
			? { ...savedSchema, properties: [...savedSchema.properties, ...fresh] }
			: savedSchema;
	}, [savedSchema, extra]);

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
	const pendingAdded = useRef<PropertyDef[]>([]);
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
			writeViews.current(pending.current, pendingAdded.current);
			pending.current = null;
			pendingAdded.current = [];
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

	const saveViews = (next: View[], added: PropertyDef[] = []) => {
		setViews(next);
		pending.current = next;
		if (added.length > 0) {
			// Rows can get a value for it right away, so it is written first.
			setExtra((list) => [...list, ...added]);
			pendingAdded.current = [...pendingAdded.current, ...added];
			flush();
			return;
		}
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

	// On phones the views slide under their tabs. In a calendar a finger turns
	// the months, so there only a tap on a tab does.
	const slide = useTabSlide({
		atEdge: true,
		drag: view.type !== "calendar",
		onTab: pick,
		phone: isPhone,
		tab: view.id,
		tabs: views.map(({ id }) => id),
	});

	// A map that slides in is fetched before a finger gets to it.
	const place = views.indexOf(view);
	const mapBeside = [views[place - 1], views[place + 1]].some(
		(item) => item?.type === "map"
	);
	useEffect(() => {
		if (mapBeside && isPhone()) {
			mapPart.load().catch(() => undefined);
		}
	}, [mapBeside]);

	// Back and Forward between views of this database.
	useEffect(() => {
		const onPopState = () => {
			setActiveId(viewInUrl());
			setOpen(null);
		};
		window.addEventListener("popstate", onPopState);
		return () => window.removeEventListener("popstate", onPopState);
	}, []);

	const changeView = (patch: Partial<View>, added?: PropertyDef[]) =>
		saveViews(
			views.map((item) => (item.id === view.id ? { ...item, ...patch } : item)),
			added
		);

	/** Shows this view as another kind, with the property that kind goes by. */
	const showAs = (type: ViewType) => {
		const { added, patch } = setUpView(schema, type, view);
		changeView({ ...patch, type }, added);
	};

	const addView = (type: ViewType) => {
		const { added, patch } = setUpView(schema, type, view);
		const made = normalizeView(
			{ ...patch, name: freshName(views, VIEW_NAME[type]), type },
			newId()
		);
		saveViews([...views, made], added);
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
			const row: DatabaseRow = {
				cover: null,
				icon: null,
				intro: "",
				path: made.path,
				title: made.title,
				values,
			};
			setRows((list) => [...(list ?? []), row]);
			onChanged();
			return row;
		},
		[workspace, path, onChanged]
	);

	const onSortsChange = useCallback(
		(id: string, sorts: Sort[]) => {
			setViews((list) => {
				const next = list.map((item) =>
					item.id === id ? { ...item, sorts } : item
				);
				pending.current = next;
				if (timer.current) {
					clearTimeout(timer.current);
				}
				timer.current = setTimeout(flush, SAVE_DELAY);
				return next;
			});
		},
		[flush]
	);

	if (!rows) {
		return null;
	}

	return (
		<div className="mb-2 flex flex-col">
			<div className="flex h-9 items-center gap-1">
				<ViewTabs
					active={view}
					mark={slide.mark}
					onAdd={addView}
					onPick={slide.to}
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
					onType={showAs}
					schema={schema}
					view={view}
					views={views}
				/>
				<Button
					className="ml-1 h-7 px-2.5"
					onClick={() => addRow(create, schema, view, onOpenRow)}
					size="sm"
				>
					New
				</Button>
			</div>
			<TabPanes
				className="scroll-mt-12 max-md:-mx-5 max-md:px-5"
				slide={slide}
				tab={view.id}
			>
				{(id) => {
					const each = views.find((item) => item.id === id) ?? view;
					return (
						<ViewPane
							onCreate={create}
							onEdit={edit}
							onOpenFilter={() => setOpen("filter")}
							onOpenRow={onOpenRow}
							onOpenSort={() => setOpen("sort")}
							onRestore={restore}
							onSetUp={() => showAs(each.type)}
							onSortsChange={onSortsChange}
							onTrash={trash}
							onZoom={(zoom) => changeView({ zoom })}
							place={`${workspace.id}:${path}:${each.id}`}
							rows={rows}
							schema={schema}
							view={each}
						/>
					);
				}}
			</TabPanes>
		</div>
	);
}
