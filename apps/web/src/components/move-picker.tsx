"use client";

import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import { Input } from "@ground/ui/components/input";
import {
	CornerUpLeftIcon,
	FileTextIcon,
	FolderIcon,
	XIcon,
} from "lucide-react";
import { type RefObject, useMemo, useRef, useState } from "react";
import { PageIconGlyph } from "@/components/page-icon";
import { type DropPlace, moveTargets, topLevelTarget } from "@/lib/page-moves";
import type { TreeNode } from "@/lib/workspace";

const ROW =
	"flex min-h-10 pointer-coarse:min-h-12 w-full items-center gap-2.5 rounded-2xl px-3 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent";

function TargetIcon({ node }: { node: TreeNode }) {
	if (node.icon) {
		return <PageIconGlyph className="size-4 text-sm" icon={node.icon} />;
	}
	const Icon = node.kind === "folder" ? FolderIcon : FileTextIcon;
	return <Icon className="size-4 shrink-0 text-muted-foreground" />;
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
}: {
	moving: TreeNode[];
	nodes: TreeNode[];
	onMove: (nodes: TreeNode[], target: TreeNode, place: DropPlace) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const searchRef = useRef<HTMLInputElement | null>(null);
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
				moving={moving}
				nodes={nodes}
				onPick={(target, place) => {
					onOpenChange(false);
					onMove(moving, target, place);
				}}
				searchRef={searchRef}
			/>
		</Dialog>
	);
}

/** The search and the places; it mounts with the sheet, so each opening starts blank. */
function MoveList({
	moving,
	nodes,
	onPick,
	searchRef,
}: {
	moving: TreeNode[];
	nodes: TreeNode[];
	onPick: (target: TreeNode, place: DropPlace) => void;
	searchRef: RefObject<HTMLInputElement | null>;
}) {
	const [query, setQuery] = useState("");
	const targets = useMemo(() => moveTargets(nodes, moving), [nodes, moving]);
	const top = useMemo(() => topLevelTarget(nodes, moving), [nodes, moving]);
	const search = query.trim().toLowerCase();
	const shown = search
		? targets.filter(({ node }) => node.title.toLowerCase().includes(search))
		: targets;
	const topRow = top && !search ? top : null;
	return (
		<>
			<div className="shrink-0 px-3 pb-2">
				<Input
					aria-label="Search pages"
					enterKeyHint="go"
					onChange={(event) => setQuery(event.target.value)}
					onKeyDown={(event) => {
						const [first] = shown;
						if (event.key === "Enter" && first) {
							event.preventDefault();
							onPick(first.node, "inside");
						}
					}}
					placeholder="Search pages"
					ref={searchRef}
					value={query}
				/>
			</div>
			<ul className="m-0 flex min-h-0 list-none flex-col gap-0.5 overflow-y-auto overscroll-contain px-3 pb-3">
				{topRow ? (
					<li>
						<button
							className={ROW}
							onClick={() => onPick(topRow, "after")}
							type="button"
						>
							<CornerUpLeftIcon className="size-4 shrink-0 text-muted-foreground" />
							Top level
						</button>
					</li>
				) : null}
				{shown.map(({ node, trail }) => (
					<li key={node.path}>
						<button
							className={ROW}
							onClick={() => onPick(node, "inside")}
							type="button"
						>
							<TargetIcon node={node} />
							<span className="flex min-w-0 flex-1 flex-col">
								<span className="truncate">{node.title}</span>
								{trail.length > 0 ? (
									<span className="truncate text-[12px] text-muted-foreground">
										{trail.join(" / ")}
									</span>
								) : null}
							</span>
						</button>
					</li>
				))}
				{shown.length === 0 && !topRow ? (
					<li className="px-3 py-6 text-center text-muted-foreground text-sm">
						{search ? "No pages match" : "No other pages to move into"}
					</li>
				) : null}
			</ul>
		</>
	);
}
