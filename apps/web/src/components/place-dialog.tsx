"use client";

import { Button } from "@ground/ui/components/button";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { Input } from "@ground/ui/components/input";
import { MapPin, XIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { type FoundPlace, searchPlaces } from "@/lib/place-search";
import type { Place } from "@/lib/places";

/**
 * Picks a place for a row (docs/design/app-ui.md, Map): search by name, or
 * take the middle of the map under a name of your own.
 */

type Search =
	| { found: FoundPlace[]; state: "found" }
	| { state: "failed" | "idle" | "searching" };

const NOTE: Record<Exclude<Search["state"], "found">, string> = {
	failed: "The search did not answer. Check the connection and try again.",
	idle: "Searches go to Photon, a free search of OpenStreetMap. Only what you type here is sent.",
	searching: "Searching",
};

function PlaceForm({
	middle,
	onPick,
	start,
}: {
	middle: (() => Pick<Place, "lat" | "lng">) | null;
	onPick: (place: Place) => void;
	start: string;
}) {
	const [text, setText] = useState(start);
	const [search, setSearch] = useState<Search>({ state: "idle" });
	const words = text.trim();
	const busy = search.state === "searching";

	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (!words || busy) {
			return;
		}
		setSearch({ state: "searching" });
		searchPlaces(words).then(
			(found) => setSearch({ found, state: "found" }),
			() => setSearch({ state: "failed" })
		);
	};

	return (
		<div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 pb-5">
			<form className="flex gap-2" onSubmit={submit}>
				<Input
					aria-label="Place"
					onChange={(event) => setText(event.target.value)}
					placeholder="Address, city or landmark"
					value={text}
				/>
				<Button className="tap-h" disabled={!words || busy} type="submit">
					Search
				</Button>
			</form>
			{search.state === "found" ? (
				<ul className="flex flex-col gap-0.5">
					{search.found.map((item, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: two results can be the same in every field
						<li key={at}>
							<button
								className="tap-h flex w-full min-w-0 flex-col rounded-2xl px-3 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent"
								data-place
								onClick={() => onPick(item.place)}
								type="button"
							>
								<span className="truncate text-sm">{item.title}</span>
								<span className="truncate text-muted-foreground text-xs">
									{item.detail}
								</span>
							</button>
						</li>
					))}
				</ul>
			) : null}
			<p className="text-[13px] text-muted-foreground" role="status">
				{search.state === "found" ? null : NOTE[search.state]}
				{search.state === "found" && search.found.length === 0
					? "Nothing found. Try fewer words, or add the city."
					: null}
			</p>
			{middle ? (
				<div className="flex" data-phone-drawer="footer">
					<Button
						onClick={() => onPick({ ...middle(), name: words })}
						variant="secondary"
					>
						<MapPin />
						Use the middle of the map
					</Button>
				</div>
			) : null}
		</div>
	);
}

export function PlaceDialog({
	middle,
	onOpenChange,
	onPick,
	open,
	start,
	title,
}: {
	/** The middle of the map, or null when there is no map. */
	middle: (() => Pick<Place, "lat" | "lng">) | null;
	onOpenChange: (open: boolean) => void;
	onPick: (place: Place) => void;
	open: boolean;
	/** What the field starts with. */
	start: string;
	title: string;
}) {
	return (
		<Dialog
			className="md:w-[440px]"
			description="Search for a place, or use the middle of the map"
			onOpenChange={onOpenChange}
			open={open}
			title={title}
		>
			<div className="flex h-12 shrink-0 items-center justify-between gap-2 pr-2 pl-5">
				<h2 className="m-0 min-w-0 truncate font-medium text-base">{title}</h2>
				<DialogClose
					aria-label="Close"
					className="tap flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<PlaceForm middle={middle} onPick={onPick} start={start} />
		</Dialog>
	);
}
