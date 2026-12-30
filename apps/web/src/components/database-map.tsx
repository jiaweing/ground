"use client";

import type { PropertyDef } from "@ground/core/model/database";
import { Button } from "@ground/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@ground/ui/components/popover";
import { cn } from "@ground/ui/lib/utils";
import { MapPin, Maximize, Minus, Plus } from "lucide-react";
import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState } from "react";
import { HEAD_BUTTON } from "@/components/database-dates";
import { PageIconGlyph } from "@/components/page-icon";
import { PlaceDialog } from "@/components/place-dialog";
import { rowValue } from "@/lib/database-values";
import type { DatabaseRow } from "@/lib/pages";
import {
	boundsOf,
	groupPlaces,
	type Place,
	type PlaceGroup,
	placeName,
	placeOf,
	placeText,
} from "@/lib/places";
import { useViewPlace } from "@/lib/view-place";

/**
 * A map view (docs/design/app-ui.md, Map): a marker per row on its place,
 * close ones as one marker with their number. The map is OpenStreetMap by
 * OpenFreeMap, which needs no key; the pages themselves never leave the
 * device. Without a map, the rows are a list with their places.
 */

setWorkerUrl("/map/maplibre-gl-worker.js");

/** The map's box. MapLibre has light credits only, so dark mode colours them here. */
const MAP_BOX =
	"relative isolate h-[min(70vh,640px)] min-h-96 overflow-hidden rounded-2xl bg-muted dark:[&_.maplibregl-ctrl-attrib]:bg-popover! dark:[&_.maplibregl-ctrl-attrib]:text-popover-foreground! dark:[&_.maplibregl-ctrl-attrib_a]:text-muted-foreground! dark:[&_.maplibregl-ctrl-attrib-button]:invert";

const STYLE = {
	dark: "https://tiles.openfreemap.org/styles/dark",
	light: "https://tiles.openfreemap.org/styles/positron",
} as const;

/** Room around the rows when the map shows them all, in px. */
const ROOM = 56;
/** One row alone does not zoom in to its front door. */
const CLOSEST = 11;
/** Markers nearer than this become one, in px. */
const REACH = 56;
/** How far out of sight a marker is still drawn, for its label. */
const EDGE = 80;

interface PlacedRow {
	place: Place;
	row: DatabaseRow;
}

interface Camera {
	lat: number;
	lng: number;
	zoom: number;
}

const isCamera = (saved: unknown): saved is Camera => {
	const { lat, lng, zoom } = (saved ?? {}) as Partial<Camera>;
	return (
		[lat, lng, zoom].every(Number.isFinite) &&
		Math.abs(lat ?? 91) <= 90 &&
		(zoom ?? -1) >= 0
	);
};

type Trouble = "failed" | "unsupported";

const TROUBLE: Record<Trouble, string> = {
	failed: "The map did not load. Check the connection and try again.",
	unsupported: "This browser cannot draw the map, so here is the list.",
};

const boundsFor = (items: PlacedRow[]) => boundsOf(items.map((i) => i.place));

/** The map itself. A new `key` starts it again. */
function MapCanvas({
	camera,
	items,
	onMap,
	onTrouble,
	style,
}: {
	camera: Camera | null;
	items: PlacedRow[];
	onMap: (map: MapLibreMap | null) => void;
	onTrouble: (trouble: Trouble) => void;
	style: string;
}) {
	const holder = useRef<HTMLDivElement>(null);
	const first = useRef({ camera, items, style });
	const made = useRef<MapLibreMap | null>(null);

	useEffect(() => {
		const container = holder.current;
		if (!container) {
			return;
		}
		const { camera: from, items: rows, style: look } = first.current;
		const bounds = from ? null : boundsFor(rows);
		let map: MapLibreMap;
		try {
			map = new MapLibreMap({
				...(bounds
					? { bounds, fitBoundsOptions: { maxZoom: CLOSEST, padding: ROOM } }
					: {
							center: from ? [from.lng, from.lat] : [0, 20],
							zoom: from?.zoom ?? 0.6,
						}),
				container,
				cooperativeGestures: true,
				dragRotate: false,
				pitchWithRotate: false,
				style: look,
				touchPitch: false,
			});
		} catch {
			onTrouble("unsupported");
			return;
		}
		map.touchZoomRotate.disableRotation();
		let drawn = false;
		map.once("style.load", () => {
			drawn = true;
		});
		// A tile that fails later leaves a blank square, which the next one fills.
		map.on("error", () => {
			if (!drawn) {
				onTrouble("failed");
			}
		});
		made.current = map;
		onMap(map);
		return () => {
			made.current = null;
			onMap(null);
			map.remove();
		};
	}, [onMap, onTrouble]);

	useEffect(() => {
		if (first.current.style !== style) {
			first.current.style = style;
			made.current?.setStyle(style);
		}
	}, [style]);

	return <div className="size-full" data-map ref={holder} />;
}

interface Spot {
	group: PlaceGroup<PlacedRow>;
	x: number;
	y: number;
}

const spotsOf = (map: MapLibreMap, items: PlacedRow[]): Spot[] => {
	const { clientHeight, clientWidth } = map.getContainer();
	const { lng: middle } = map.getCenter();
	return groupPlaces(items, map.getZoom(), REACH).flatMap((group) => {
		// The world repeats sideways: the copy nearest to the middle is in sight.
		const lng = group.lng + 360 * Math.round((middle - group.lng) / 360);
		const { x, y } = map.project([lng, group.lat]);
		const seen =
			x > -EDGE &&
			y > -EDGE &&
			x < clientWidth + EDGE &&
			y < clientHeight + EDGE;
		return seen ? [{ group, x, y }] : [];
	});
};

function PlaceRow({
	item: { place, row },
	onChangePlace,
	onOpenRow,
}: {
	item: PlacedRow;
	onChangePlace: (row: DatabaseRow) => void;
	onOpenRow: (path: string) => void;
}) {
	return (
		<li className="flex min-w-0 flex-col gap-1.5">
			<div className="flex min-w-0 flex-col">
				<span className="line-clamp-2 font-medium text-sm [overflow-wrap:anywhere]">
					{row.title}
				</span>
				<span className="line-clamp-2 text-muted-foreground text-xs">
					{placeName(placeText(place))}
				</span>
			</div>
			<div className="flex gap-1.5">
				<Button onClick={() => onOpenRow(row.path)} size="sm">
					Open
				</Button>
				<Button
					onClick={() => onChangePlace(row)}
					size="sm"
					variant="secondary"
				>
					Change place
				</Button>
			</div>
		</li>
	);
}

function Marker({
	onChangePlace,
	onOpenRow,
	spot: { group, x, y },
}: {
	onChangePlace: (row: DatabaseRow) => void;
	onOpenRow: (path: string) => void;
	spot: Spot;
}) {
	const { items } = group;
	const [only] = items;
	const alone = items.length === 1 && only ? only.row : null;
	return (
		<Popover>
			<PopoverTrigger
				aria-label={alone ? alone.title : `${items.length} rows here`}
				className="group/marker pointer-events-auto absolute top-0 left-0 outline-none"
				data-marker={items.length}
				style={{ transform: `translate(${x}px, ${y}px)` }}
			>
				<span
					className={cn(
						"absolute flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-brand font-medium text-brand-foreground text-sm tabular-nums ring-2 ring-background transition-transform group-hover/marker:scale-110 group-focus-visible/marker:scale-110 group-focus-visible/marker:ring-foreground group-data-popup-open/marker:scale-110",
						!alone && "size-9",
						alone?.icon && "bg-popover text-foreground"
					)}
				>
					{alone?.icon ? (
						<PageIconGlyph
							className="flex size-4.5 items-center justify-center text-base"
							icon={alone.icon}
						/>
					) : null}
					{alone && !alone.icon ? <MapPin className="size-4" /> : null}
					{alone ? null : items.length}
				</span>
				{alone ? (
					<span className="absolute top-5 max-w-32 -translate-x-1/2 truncate rounded-md bg-background/85 px-1.5 py-0.5 text-foreground text-xs">
						{alone.title}
					</span>
				) : null}
			</PopoverTrigger>
			<PopoverContent
				className="max-h-80 w-64 gap-3 overflow-auto"
				sideOffset={20}
			>
				<PopoverTitle className={alone ? "sr-only" : "text-sm"}>
					{alone ? alone.title : `${items.length} rows here`}
				</PopoverTitle>
				<ul className="flex flex-col gap-4">
					{items.map((item) => (
						<PlaceRow
							item={item}
							key={item.row.path}
							onChangePlace={onChangePlace}
							onOpenRow={onOpenRow}
						/>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}

/** The markers over the map, kept on their places while it moves. */
function Markers({
	items,
	map,
	onChangePlace,
	onOpenRow,
}: {
	items: PlacedRow[];
	map: MapLibreMap;
	onChangePlace: (row: DatabaseRow) => void;
	onOpenRow: (path: string) => void;
}) {
	const [spots, setSpots] = useState<Spot[]>([]);
	useEffect(() => {
		const measure = () => setSpots(spotsOf(map, items));
		measure();
		map.on("move", measure);
		map.on("resize", measure);
		return () => {
			map.off("move", measure);
			map.off("resize", measure);
		};
	}, [map, items]);
	return (
		<div className="pointer-events-none absolute inset-0 overflow-hidden">
			{spots.map((spot) => (
				<Marker
					key={spot.group.items[0]?.row.path}
					onChangePlace={onChangePlace}
					onOpenRow={onOpenRow}
					spot={spot}
				/>
			))}
		</div>
	);
}

const CONTROL =
	"tap flex size-8 items-center justify-center rounded-xl bg-popover text-foreground outline-none transition-colors hover:bg-accent focus-visible:bg-accent";

function Controls({ items, map }: { items: PlacedRow[]; map: MapLibreMap }) {
	const showAll = () => {
		const bounds = boundsFor(items);
		if (bounds) {
			map.fitBounds(bounds, { maxZoom: CLOSEST, padding: ROOM });
		}
	};
	return (
		<div className="absolute top-2 right-2 flex flex-col gap-1">
			<button
				aria-label="Zoom in"
				className={CONTROL}
				onClick={() => map.zoomIn()}
				type="button"
			>
				<Plus className="size-4" />
			</button>
			<button
				aria-label="Zoom out"
				className={CONTROL}
				onClick={() => map.zoomOut()}
				type="button"
			>
				<Minus className="size-4" />
			</button>
			{items.length > 0 ? (
				<button
					aria-label="Show all"
					className={CONTROL}
					onClick={showAll}
					type="button"
				>
					<Maximize className="size-4" />
				</button>
			) : null}
		</div>
	);
}

/** Rows that are not on the map yet, each with a way to put it there. */
function UnplacedRows({
	onChangePlace,
	onOpenRow,
	rows,
}: {
	onChangePlace: (row: DatabaseRow) => void;
	onOpenRow: (path: string) => void;
	rows: DatabaseRow[];
}) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<Popover>
			<PopoverTrigger className={HEAD_BUTTON}>
				{rows.length} without a place
			</PopoverTrigger>
			<PopoverContent align="end" className="max-h-96 w-80 gap-2 overflow-auto">
				<PopoverTitle className="text-sm">Without a place</PopoverTitle>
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
							<Button
								onClick={() => onChangePlace(row)}
								size="sm"
								variant="secondary"
							>
								Set place
							</Button>
						</li>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	);
}

export function DatabaseMap({
	onCreate,
	onOpenRow,
	onSetPlace,
	place,
	rows,
	storageKey,
}: {
	/** Adds a row at this place, as its property value. */
	onCreate: (value: string) => void;
	onOpenRow: (path: string) => void;
	onSetPlace: (path: string, value: string) => void;
	place: PropertyDef;
	rows: DatabaseRow[];
	storageKey: string;
}) {
	const { resolvedTheme } = useTheme();
	const style = resolvedTheme === "dark" ? STYLE.dark : STYLE.light;
	const [camera, keepCamera] = useViewPlace<Camera | null>(
		storageKey,
		null,
		isCamera
	);
	const [attempt, setAttempt] = useState(0);
	const [map, setMap] = useState<MapLibreMap | null>(null);
	const [trouble, setTrouble] = useState<Trouble | null>(null);
	/** The row whose place is being picked; null for a new row. */
	const [target, setTarget] = useState<DatabaseRow | null>(null);
	const [picking, setPicking] = useState(false);

	const items = useMemo(
		() =>
			rows.flatMap((row): PlacedRow[] => {
				const at = placeOf(rowValue(row, place));
				return at ? [{ place: at, row }] : [];
			}),
		[rows, place]
	);
	const unplaced = useMemo(
		() => rows.filter((row) => !placeOf(rowValue(row, place))),
		[rows, place]
	);

	useEffect(() => {
		if (!map) {
			return;
		}
		const keep = () => {
			const { lat, lng } = map.getCenter().wrap();
			keepCamera({ lat, lng, zoom: map.getZoom() });
		};
		map.on("moveend", keep);
		return () => {
			map.off("moveend", keep);
		};
	}, [map, keepCamera]);

	const pickFor = (row: DatabaseRow | null) => {
		setTarget(row);
		setPicking(true);
	};
	const onPick = (picked: Place) => {
		setPicking(false);
		const zoom = Math.max(map?.getZoom() ?? 0, CLOSEST);
		const center: [number, number] = [picked.lng, picked.lat];
		if (target) {
			onSetPlace(target.path, placeText(picked));
			map?.easeTo({ center, zoom });
		} else {
			// The new row opens now; Back comes to the map where it is.
			map?.jumpTo({ center, zoom });
			onCreate(placeText(picked));
		}
	};
	const middle = () => {
		const { lat, lng } = map?.getCenter().wrap() ?? { lat: 0, lng: 0 };
		return { lat, lng };
	};

	return (
		<div className="mb-6 flex flex-col gap-1">
			<link href="/map/maplibre-gl.css" rel="stylesheet" />
			{unplaced.length > 0 ? (
				<div className="flex h-9 items-center justify-end">
					<UnplacedRows
						onChangePlace={pickFor}
						onOpenRow={onOpenRow}
						rows={unplaced}
					/>
				</div>
			) : null}
			{trouble ? (
				<div className="flex flex-col gap-2 rounded-2xl bg-muted/60 p-3">
					<div className="flex min-h-8 items-center justify-between gap-3">
						<p className="text-muted-foreground text-sm">{TROUBLE[trouble]}</p>
						{trouble === "failed" ? (
							<Button
								onClick={() => {
									setTrouble(null);
									setAttempt(attempt + 1);
								}}
								size="sm"
								variant="secondary"
							>
								Try again
							</Button>
						) : null}
					</div>
					<ul className="flex flex-col">
						{items.map((item) => (
							<li key={item.row.path}>
								<button
									className="flex h-9 w-full min-w-0 items-center gap-3 rounded-lg px-2 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
									onClick={() => onOpenRow(item.row.path)}
									type="button"
								>
									<span className="min-w-0 flex-1 truncate">
										{item.row.title}
									</span>
									<span className="min-w-0 max-w-1/2 truncate text-[13px] text-muted-foreground">
										{placeName(placeText(item.place))}
									</span>
								</button>
							</li>
						))}
					</ul>
				</div>
			) : (
				<div className={MAP_BOX}>
					<MapCanvas
						camera={camera}
						items={items}
						key={attempt}
						onMap={setMap}
						onTrouble={setTrouble}
						style={style}
					/>
					{map ? (
						<>
							<Markers
								items={items}
								map={map}
								onChangePlace={pickFor}
								onOpenRow={onOpenRow}
							/>
							<Controls items={items} map={map} />
						</>
					) : null}
				</div>
			)}
			<Button
				className="justify-start self-start text-muted-foreground"
				onClick={() => pickFor(null)}
				size="sm"
				variant="ghost"
			>
				<Plus />
				New
			</Button>
			<p className="px-2 text-muted-foreground text-xs tabular-nums">
				{rows.length === 1 ? "1 row" : `${rows.length} rows`}
			</p>
			<PlaceDialog
				middle={map ? middle : null}
				onOpenChange={setPicking}
				onPick={onPick}
				open={picking}
				start={target ? target.title : ""}
				title={target ? `Place of ${target.title}` : "New row at a place"}
			/>
		</div>
	);
}
