"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import {
	CheckIcon,
	ChevronRightIcon,
	ListXIcon,
	MoreHorizontalIcon,
	PlusIcon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import {
	type MenuAnchor,
	menuPoint,
	pointAnchor,
} from "@/components/page-menu";
import { ACTION_TAP, onHover, ROW_BUTTON } from "@/components/page-row";
import { WorkspaceIcon, WorkspaceName } from "@/components/workspace-name";
import { LONG_PRESS_CLASS, longPress } from "@/lib/long-press";
import { storedChoice } from "@/lib/stored-choice";
import { OWN_PAGES, type WorkspaceEntry } from "@/lib/workspaces";

const SHOWN = ["open", "closed"] as const;
const workspacesShown = storedChoice("ground:sidebar-workspaces", SHOWN);
const pagesShown = storedChoice("ground:sidebar-pages", SHOWN);

/** The name of a part of the sidebar, which opens and closes it. */
function SectionHeader({
	children,
	label,
	onToggle,
	open,
}: {
	/** A button at the right. */
	children?: ReactNode;
	label: string;
	onToggle: () => void;
	open: boolean;
}) {
	return (
		<div className="group/row flex h-6 pointer-coarse:h-11 shrink-0 items-center rounded-xl pr-1 text-muted-foreground hover:text-foreground">
			<button
				aria-expanded={open}
				className="flex h-full min-w-0 flex-1 items-center gap-1 rounded-xl pl-2 text-left font-medium text-xs outline-none focus-visible:bg-sidebar-accent"
				onClick={onToggle}
				type="button"
			>
				{label}
				<ChevronRightIcon
					className={cn(
						"size-3 text-muted-foreground/70 transition-transform duration-100",
						open && "rotate-90"
					)}
				/>
			</button>
			{children}
		</div>
	);
}

/** One workspace: a click opens it, `...` and a right-click take a folder off the list. */
function WorkspaceRow({
	entries,
	entry,
	onOpen,
	onRemove,
	open,
	touch,
}: {
	entries: WorkspaceEntry[];
	entry: WorkspaceEntry;
	onOpen: () => void;
	/** Null for Ground's own pages, which stay. */
	onRemove: (() => void) | null;
	open: boolean;
	touch: boolean;
}) {
	const moreRef = useRef<HTMLButtonElement | null>(null);
	const [menu, setMenu] = useState<MenuAnchor | null>(null);
	const hold = onRemove ? longPress((x, y) => setMenu(pointAnchor(x, y))) : {};
	return (
		<li>
			{/* biome-ignore lint/a11y: the row's buttons are the keyboard path; right-click and a long press add to them */}
			<div
				{...hold}
				className={cn(
					"group/row relative flex min-h-7 pointer-coarse:min-h-11 items-center gap-1 rounded-xl pr-1 text-sm hover:bg-sidebar-accent hover:text-foreground has-[:focus-visible]:bg-sidebar-accent has-[:focus-visible]:text-foreground",
					LONG_PRESS_CLASS,
					touch && "min-h-9",
					open ? "font-medium text-foreground" : "text-muted-foreground"
				)}
				onContextMenu={(event) => {
					event.preventDefault();
					if (onRemove) {
						setMenu(menuPoint(event));
					}
				}}
			>
				<button
					aria-current={open ? "true" : undefined}
					className="flex min-w-0 flex-1 items-center gap-2 self-stretch py-1 pl-2 text-left outline-none [&_svg]:size-4 [&_svg]:shrink-0"
					onClick={onOpen}
					title={entry.path ?? undefined}
					type="button"
				>
					<WorkspaceIcon entry={entry} />
					<WorkspaceName entries={entries} entry={entry} />
				</button>
				{onRemove ? (
					<button
						aria-label={`More for the workspace ${entry.name}`}
						className={cn(
							ROW_BUTTON,
							ACTION_TAP,
							menu ? "bg-foreground/10" : onHover(touch)
						)}
						onClick={() => setMenu(moreRef)}
						ref={moreRef}
						type="button"
					>
						<MoreHorizontalIcon className="size-3.5" />
					</button>
				) : null}
				{open ? (
					<span className="flex size-5 shrink-0 items-center justify-center">
						<CheckIcon className="size-3.5" />
					</span>
				) : null}
			</div>
			{menu && onRemove ? (
				<DropdownMenu
					defaultOpen
					modal={false}
					onOpenChange={(next) => {
						if (!next) {
							setMenu(null);
						}
					}}
				>
					<DropdownMenuContent
						anchor={menu}
						className="w-max min-w-48 max-w-[calc(100vw-24px)]"
					>
						<DropdownMenuItem
							onClick={() => {
								setMenu(null);
								onRemove();
							}}
						>
							<ListXIcon />
							Remove from list
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			) : null}
		</li>
	);
}

/**
 * The sidebar's list: the workspaces once there are two, then the pages of
 * the open one (docs/design/app-ui.md, Sidebar). With one workspace the
 * pages stand alone, without a name above them.
 */
export function SidebarSections({
	children,
	entries,
	entry,
	onOpenFolder,
	onRemove,
	onSwitch,
	touch,
}: {
	/** The pages. */
	children: ReactNode;
	entries: WorkspaceEntry[];
	/** The open workspace. */
	entry: WorkspaceEntry;
	/** Null where the browser cannot open a folder. */
	onOpenFolder: (() => void) | null;
	onRemove: (entry: WorkspaceEntry) => void;
	onSwitch: (entry: WorkspaceEntry) => void;
	touch: boolean;
}) {
	const listOpen = workspacesShown.useChoice() === "open";
	const pagesOpen = pagesShown.useChoice() === "open";
	if (entries.length < 2) {
		return children;
	}
	return (
		<>
			<SectionHeader
				label="Workspaces"
				onToggle={() => workspacesShown.set(listOpen ? "closed" : "open")}
				open={listOpen}
			>
				{onOpenFolder ? (
					<button
						aria-label="Open a Markdown folder"
						className={cn(ROW_BUTTON, ACTION_TAP, onHover(touch))}
						onClick={onOpenFolder}
						title="Open a Markdown folder"
						type="button"
					>
						<PlusIcon className="size-3.5" />
					</button>
				) : null}
			</SectionHeader>
			{listOpen ? (
				<ul aria-label="Workspaces" className="m-0 shrink-0 list-none p-0">
					{entries.map((other) => (
						<WorkspaceRow
							entries={entries}
							entry={other}
							key={other.id}
							onOpen={() => {
								if (other.id !== entry.id) {
									onSwitch(other);
								}
							}}
							onRemove={
								other.id === OWN_PAGES.id ? null : () => onRemove(other)
							}
							open={other.id === entry.id}
							touch={touch}
						/>
					))}
				</ul>
			) : null}
			<div className="h-3 shrink-0" />
			<SectionHeader
				label="Pages"
				onToggle={() => pagesShown.set(pagesOpen ? "closed" : "open")}
				open={pagesOpen}
			/>
			{pagesOpen ? children : null}
		</>
	);
}
