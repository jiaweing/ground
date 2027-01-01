"use client";

import { dirname } from "@ground/core/files/paths";
import { Dialog, DialogClose } from "@ground/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
} from "@ground/ui/components/dropdown-menu";
import { cn } from "@ground/ui/lib/utils";
import { FileTextIcon, RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { type MenuAnchor, pointAnchor } from "@/components/page-menu";
import { LONG_PRESS_CLASS, longPress } from "@/lib/long-press";
import type { TreeNode } from "@/lib/workspace";

const ROW_BUTTON =
	"tap-h h-8 shrink-0 rounded-full px-3 font-medium text-[13px] outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-60";

/**
 * Trash: pages moved to `.trash/`, by title. Restore puts a page back where
 * it was; Delete removes it and its subpages for good, after a second click.
 * A right-click on a row, or a finger held on it, offers the same two.
 */
export function TrashDialog({
	onDelete,
	onOpenChange,
	onRestore,
	open,
	pages,
}: {
	onDelete: (page: TreeNode) => Promise<void>;
	onOpenChange: (open: boolean) => void;
	onRestore: (page: TreeNode) => Promise<void>;
	open: boolean;
	/** Trashed pages, with paths inside `.trash/`. */
	pages: TreeNode[];
}) {
	const [confirming, setConfirming] = useState<string | null>(null);
	const [busy, setBusy] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [menu, setMenu] = useState<{
		anchor: MenuAnchor;
		page: TreeNode;
	} | null>(null);

	const openMenu = (x: number, y: number, page: TreeNode) => {
		if (busy === null) {
			setMenu({ anchor: pointAnchor(x, y), page });
		}
	};

	const run = async (
		page: TreeNode,
		action: (page: TreeNode) => Promise<void>
	) => {
		setBusy(page.path);
		setError(null);
		try {
			await action(page);
			setConfirming(null);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setBusy(null);
		}
	};

	return (
		<Dialog
			className="md:w-[480px]"
			description="Pages moved to the trash"
			onOpenChange={(next) => {
				setConfirming(null);
				setError(null);
				onOpenChange(next);
			}}
			open={open}
			title="Trash"
		>
			<div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-5">
				<h2 className="m-0 font-medium text-base">Trash</h2>
				<DialogClose
					aria-label="Close trash"
					className="tap flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground"
				>
					<XIcon className="size-4" />
				</DialogClose>
			</div>
			<div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-3 pb-4">
				<ul className="m-0 flex list-none flex-col gap-0.5 p-0">
					{pages.map((page) => {
						const where = dirname(page.path);
						const count = countPages(page.children);
						return (
							// biome-ignore lint/a11y: the row's buttons are the keyboard path; right-click or a hold adds a menu with the same two actions
							<li
								className={cn(
									"flex min-h-11 items-center gap-2.5 rounded-2xl px-3 hover:bg-accent/60",
									LONG_PRESS_CLASS,
									{ "bg-accent/60": menu?.page.path === page.path }
								)}
								key={page.path}
								onContextMenu={(event) => {
									event.preventDefault();
									openMenu(event.clientX, event.clientY, page);
								}}
								{...longPress((x, y) => openMenu(x, y, page))}
							>
								{page.icon && !page.icon.includes("/") ? (
									<span className="w-4 shrink-0 text-center text-sm leading-none">
										{page.icon}
									</span>
								) : (
									<FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
								)}
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="truncate text-sm">{page.title}</span>
									{where || count > 0 ? (
										<span className="truncate text-[12px] text-muted-foreground">
											{[
												where ? `In ${where.replaceAll("/", " / ")}` : null,
												count > 0
													? `${count} subpage${count === 1 ? "" : "s"}`
													: null,
											]
												.filter(Boolean)
												.join(", ")}
										</span>
									) : null}
								</span>
								<button
									className={ROW_BUTTON}
									disabled={busy !== null}
									onClick={() => run(page, onRestore)}
									type="button"
								>
									Restore
								</button>
								<button
									className={cn(
										ROW_BUTTON,
										confirming === page.path
											? "bg-destructive/10 text-destructive hover:bg-destructive/15"
											: "text-muted-foreground"
									)}
									disabled={busy !== null}
									onBlur={() =>
										setConfirming((old) => (old === page.path ? null : old))
									}
									onClick={() =>
										confirming === page.path
											? run(page, onDelete)
											: setConfirming(page.path)
									}
									type="button"
								>
									{confirming === page.path ? "Delete forever" : "Delete"}
								</button>
							</li>
						);
					})}
				</ul>
				{menu ? (
					<DropdownMenu
						defaultOpen
						modal={false}
						onOpenChange={(next) => {
							if (!next) {
								setMenu(null);
							}
						}}
					>
						<DropdownMenuContent anchor={menu.anchor} className="w-48">
							<DropdownMenuItem
								onClick={() => {
									setMenu(null);
									run(menu.page, onRestore);
								}}
							>
								<RotateCcwIcon />
								Restore
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								onClick={() => {
									setMenu(null);
									run(menu.page, onDelete);
								}}
								variant="destructive"
							>
								<Trash2Icon />
								Delete forever
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				) : null}
				{error ? (
					<p className="m-0 px-2 text-destructive text-sm" role="alert">
						{error}
					</p>
				) : null}
			</div>
		</Dialog>
	);
}

const countPages = (nodes: TreeNode[]): number =>
	nodes.reduce(
		(sum, node) =>
			sum + (node.kind === "page" ? 1 : 0) + countPages(node.children),
		0
	);
