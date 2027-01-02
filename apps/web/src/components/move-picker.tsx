"use client";

import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@ground/ui/components/command";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { cn } from "@ground/ui/lib/utils";
import {
	CornerUpLeftIcon,
	FileTextIcon,
	FolderIcon,
	XIcon,
} from "lucide-react";
import { type RefObject, useMemo, useRef, useState } from "react";
import { PageIconGlyph } from "@/components/page-icon";
import {
	ClearRow,
	ROW_GROUP,
	RowActions,
	UndoLine,
} from "@/components/picker-parts";
import { useForget, useMemory } from "@/hooks/use-memory";
import { useOpening, usePicker } from "@/hooks/use-picker";
import { type DropPlace, moveTargets, topLevelTarget } from "@/lib/page-moves";
import { search, topOf } from "@/lib/picker-rules";
import { memoryOf, PLACES, TOP_LEVEL } from "@/lib/recent";
import type { TreeNode, Workspace } from "@/lib/workspace";

/** Somewhere to move to: inside the page or folder `node`, or the top level. */
interface Place {
	/** What it is remembered by. */
	id: string;
	name: string;
	node: TreeNode | null;
	trail: readonly string[];
}

const idOf = (place: Place): string => place.id;
const rowValue = (place: Place): string => `place:${place.id}`;
/** A page is also found by the pages above it, after every page of that name. */
const wordsOf = ({ name, trail }: Place) => ({ more: trail, name });

function PlaceIcon({ node }: { node: TreeNode | null }) {
	if (!node) {
		return <CornerUpLeftIcon />;
	}
	if (node.icon) {
		return <PageIconGlyph className="size-4 text-sm" icon={node.icon} />;
	}
	return node.kind === "folder" ? <FolderIcon /> : <FileTextIcon />;
}

/**
 * "Move to": pick the page or folder the pages go inside, or the top level.
 * The way to move pages on a phone, where the sidebar does not drag.
 */
export function MovePicker({
	moving,
	nodes,
	onMove,
	onOpenChange,
	open,
	workspace,
}: {
	moving: TreeNode[];
	nodes: TreeNode[];
	onMove: (nodes: TreeNode[], target: TreeNode, place: DropPlace) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** Whose recent and pinned places these are. */
	workspace: Workspace;
}) {
	const searchRef = useRef<HTMLInputElement | null>(null);
	const opening = useOpening(open);
	const [only] = moving;
	const title =
		moving.length > 1 ? `Move ${moving.length} pages` : `Move ${only?.title}`;
	return (
		<Dialog
			className="md:w-[440px]"
			description="Pick the page the pages go into"
			// Typing searches at once; a touch keeps the keyboard down so the list shows.
			initialFocus={(type) =>
				type === "touch" ||
				window.matchMedia("(pointer: coarse)").matches ||
				searchRef.current
			}
			onOpenChange={onOpenChange}
			open={open}
			title={title}
		>
			<div className="flex h-12 shrink-0 items-center gap-2 pr-2 pl-5">
				<h2 className="m-0 min-w-0 flex-1 truncate font-medium text-base">
					{title}
				</h2>
				<DialogClose
					aria-label="Close"
					className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<MoveList
				key={opening}
				moving={moving}
				nodes={nodes}
				onPick={(target, place) => {
					onOpenChange(false);
					onMove(moving, target, place);
				}}
				searchRef={searchRef}
				workspace={workspace}
			/>
		</Dialog>
	);
}

/** The search and the places; each opening has its own, so it starts blank. */
function MoveList({
	moving,
	nodes,
	onPick,
	searchRef,
	workspace,
}: {
	moving: TreeNode[];
	nodes: TreeNode[];
	onPick: (target: TreeNode, place: DropPlace) => void;
	searchRef: RefObject<HTMLInputElement | null>;
	workspace: Workspace;
}) {
	const [query, setQuery] = useState("");
	const memory = memoryOf(workspace);
	const known = useMemory(memory, PLACES);
	const { forget, note } = useForget(memory);
	const picker = usePicker(searchRef, note);
	const top = useMemo(() => topLevelTarget(nodes, moving), [nodes, moving]);
	const places = useMemo((): Place[] => {
		const inside = moveTargets(nodes, moving).map(({ node, trail }) => ({
			id: node.path,
			name: node.title,
			node,
			trail,
		}));
		return top
			? [{ id: TOP_LEVEL, name: "Top level", node: null, trail: [] }, ...inside]
			: inside;
	}, [nodes, moving, top]);
	const typed = query.trim();
	const { pinned, recent, rest } = topOf({
		all: places,
		idOf,
		pinned: known.pinned,
		recent: known.recent,
	});
	const found = search(
		{ all: places, idOf, recent: known.recent },
		typed,
		wordsOf
	).map(({ one }) => one);
	const pins = new Set(known.pinned);
	const forgettable = recent.map((place) => ({
		forget: () => forget(PLACES, `Removed “${place.name}”`, place.id),
		value: rowValue(place),
	}));

	const pick = (place: Place) => {
		const target = place.node ?? top;
		if (target) {
			memory.add(PLACES, { id: place.id });
			onPick(target, place.node ? "inside" : "after");
		}
	};

	const rowOf = (place: Place, isRecent = false) => {
		const value = rowValue(place);
		return (
			<CommandItem
				aria-label={[place.name, ...place.trail].join(", ")}
				className={cn(
					ROW_GROUP,
					"h-auto min-h-10 pointer-coarse:min-h-12 py-0.5"
				)}
				key={place.id}
				onSelect={() => pick(place)}
				value={value}
			>
				<PlaceIcon node={place.node} />
				<span className="flex min-w-0 flex-1 flex-col">
					<span className="truncate">{place.name}</span>
					{place.trail.length > 0 ? (
						<span className="truncate text-[12px] text-muted-foreground">
							{place.trail.join(" / ")}
						</span>
					) : null}
				</span>
				<RowActions
					isPinned={pins.has(place.id)}
					isSelected={picker.selected === value}
					name={place.name}
					onPin={() =>
						picker.change(() => memory.pin(PLACES, { id: place.id }), value)
					}
					onRemove={
						isRecent ? () => picker.remove(forgettable, value) : undefined
					}
				/>
			</CommandItem>
		);
	};

	return (
		<Command
			className="h-auto min-h-0"
			label="Search pages"
			loop
			onKeyDown={(event) =>
				picker.onKeyDown(event, query === "" ? forgettable : null)
			}
			onValueChange={picker.setSelected}
			shouldFilter={false}
			value={picker.selected}
		>
			<CommandInput
				enterKeyHint="go"
				onValueChange={setQuery}
				placeholder="Search pages"
				ref={searchRef}
				value={query}
			/>
			<CommandList>
				<CommandEmpty>
					{typed ? "No pages match" : "No other pages to move into"}
				</CommandEmpty>
				{typed ? (
					found.map((place) => rowOf(place))
				) : (
					<>
						{recent.length > 0 ? (
							<CommandGroup heading="Recent">
								{recent.map((place) => rowOf(place, true))}
								<ClearRow
									label="Clear recent places"
									onClear={() =>
										picker.change(() => forget(PLACES, "Cleared recent places"))
									}
									value="clear:places"
								/>
							</CommandGroup>
						) : null}
						{pinned.length > 0 ? (
							<CommandGroup heading="Pinned">
								{pinned.map((place) => rowOf(place))}
							</CommandGroup>
						) : null}
						{rest.length > 0 ? (
							<CommandGroup
								heading={
									recent.length + pinned.length > 0 ? "All places" : undefined
								}
							>
								{rest.map((place) => rowOf(place))}
							</CommandGroup>
						) : null}
					</>
				)}
			</CommandList>
			<UndoLine note={note} onUndo={picker.undo} />
		</Command>
	);
}
