"use client";

import type { DatabaseSchema, PropertyDef } from "@ground/core/model/database";
import { VIEW_TYPES, type View, type ViewType } from "@ground/core/model/view";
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
import { TAB, TAB_BAR, TabMark } from "@ground/ui/components/tab-slide";
import { cn } from "@ground/ui/lib/utils";
import {
	CalendarDays,
	ChartNoAxesGantt,
	LayoutGrid,
	List,
	MapPin,
	MoreHorizontal,
	Plus,
	SquareKanban,
	Table2,
} from "lucide-react";
import { type RefObject, useEffect, useRef } from "react";
import { canGroupBy } from "@/lib/database-values";
import { placePropertyOf } from "@/lib/places";
import { datePropertyOf, endPropertyOf } from "@/lib/view-dates";
import { groupPropertyOf } from "@/lib/view-setup";

/**
 * The view bar of a database (docs/design/app-ui.md, Databases): a tab per
 * view, `+` for a new one, and the open view's own choices behind `...`.
 */

export const VIEW_ICON: Record<ViewType, typeof Table2> = {
	board: SquareKanban,
	calendar: CalendarDays,
	gallery: LayoutGrid,
	list: List,
	map: MapPin,
	table: Table2,
	timeline: ChartNoAxesGantt,
};

export const VIEW_NAME: Record<ViewType, string> = {
	board: "Board",
	calendar: "Calendar",
	gallery: "Gallery",
	list: "List",
	map: "Map",
	table: "Table",
	timeline: "Timeline",
};

const ICON_BUTTON =
	"flex size-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:bg-muted data-popup-open:bg-muted";

export function ViewTabs({
	active,
	mark,
	onAdd,
	onPick,
	views,
}: {
	active: View;
	mark: RefObject<HTMLElement | null>;
	onAdd: (type: ViewType) => void;
	onPick: (id: string) => void;
	views: View[];
}) {
	const strip = useRef<HTMLDivElement>(null);
	// On a narrow screen the tabs scroll sideways: keep the open view in sight.
	useEffect(() => {
		const box = strip.current;
		const tab = box?.querySelector<HTMLElement>(
			`[data-view-tab="${CSS.escape(active.id)}"]`
		);
		// A slide brings its tab into sight on the way.
		if (!(box && tab) || "sliding" in box.dataset) {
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
			className={cn(
				TAB_BAR,
				"flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
			)}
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
							current && "bg-accent font-medium text-foreground",
							TAB
						)}
						data-tab={view.id}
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
				<DropdownMenuTrigger aria-label="Add a view" className={ICON_BUTTON}>
					<Plus className="size-4" />
				</DropdownMenuTrigger>
				<DropdownMenuContent className="w-44">
					{VIEW_TYPES.map((type) => {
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
			<TabMark className="rounded-xl" mark={mark} />
		</div>
	);
}

/** One of the view's own properties, picked in a menu of its own. */
function PropertyChoice({
	children,
	chosen,
	label,
	onPick,
	properties,
}: {
	children?: React.ReactNode;
	chosen: PropertyDef | null;
	label: string;
	onPick: (id: string) => void;
	properties: PropertyDef[];
}) {
	return (
		<DropdownMenuSub>
			<DropdownMenuSubTrigger>{label}</DropdownMenuSubTrigger>
			<DropdownMenuSubContent className="w-52">
				<DropdownMenuRadioGroup onValueChange={onPick} value={chosen?.id ?? ""}>
					{children}
					{properties.map((property) => (
						<DropdownMenuRadioItem key={property.id} value={property.id}>
							{property.name}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuSubContent>
		</DropdownMenuSub>
	);
}

/** What this kind of view goes by, when there is something to choose. */
function ViewChoices({
	onChange,
	schema: { properties },
	view,
}: {
	onChange: (patch: Partial<View>) => void;
	schema: DatabaseSchema;
	view: View;
}) {
	const dates = properties.filter((p) => p.type === "date");
	const start = datePropertyOf(properties, view.dateProperty);
	switch (view.type) {
		case "board": {
			const groups = properties.filter(canGroupBy);
			return groups.length > 1 ? (
				<PropertyChoice
					chosen={groupPropertyOf({ properties }, view)}
					label="Group by"
					onPick={(groupBy) => onChange({ groupBy })}
					properties={groups}
				/>
			) : null;
		}
		case "calendar":
			return dates.length > 1 ? (
				<PropertyChoice
					chosen={start}
					label="Date"
					onPick={(dateProperty) => onChange({ dateProperty })}
					properties={dates}
				/>
			) : null;
		case "timeline":
			return dates.length > 1 ? (
				<>
					<PropertyChoice
						chosen={start}
						label="Start date"
						onPick={(dateProperty) => onChange({ dateProperty })}
						properties={dates}
					/>
					<PropertyChoice
						chosen={endPropertyOf(properties, view.endDateProperty, start)}
						label="End date"
						onPick={(id) => onChange({ endDateProperty: id || null })}
						properties={dates.filter((p) => p !== start)}
					>
						<DropdownMenuRadioItem value="">None</DropdownMenuRadioItem>
					</PropertyChoice>
				</>
			) : null;
		case "map": {
			const places = properties.filter((p) => p.type === "place");
			return places.length > 1 ? (
				<PropertyChoice
					chosen={placePropertyOf(properties, view.placeProperty)}
					label="Place"
					onPick={(placeProperty) => onChange({ placeProperty })}
					properties={places}
				/>
			) : null;
		}
		default:
			return null;
	}
}

export function ViewMenu({
	onChange,
	onDelete,
	onDuplicate,
	onType,
	schema,
	view,
	views,
}: {
	onChange: (patch: Partial<View>) => void;
	onDelete: () => void;
	onDuplicate: () => void;
	onType: (type: ViewType) => void;
	schema: DatabaseSchema;
	view: View;
	views: View[];
}) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger aria-label="View options" className={ICON_BUTTON}>
				<MoreHorizontal className="size-4" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-52">
				<ViewChoices onChange={onChange} schema={schema} view={view} />
				<DropdownMenuSub>
					<DropdownMenuSubTrigger>Show as</DropdownMenuSubTrigger>
					<DropdownMenuSubContent className="w-44">
						<DropdownMenuRadioGroup onValueChange={onType} value={view.type}>
							{VIEW_TYPES.map((type) => (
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
