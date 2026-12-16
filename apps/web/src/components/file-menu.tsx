"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
} from "@ground/ui/components/dropdown-menu";
import {
	AppWindowIcon,
	DownloadIcon,
	FolderOpenIcon,
	type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { MenuAnchor } from "@/components/page-tree";
import {
	isComputerApp,
	isMobileApp,
	openInApp,
	showInFolder,
} from "@/lib/desktop-folder";
import { download } from "@/lib/download";
import { fileHandle, type Workspace } from "@/lib/workspace";

/** Something to do with a file that is not a page. */
export interface FileAction {
	icon: LucideIcon;
	label: string;
	run: () => void;
}

/**
 * What the file at `path` offers: its own app and its folder where the desktop
 * app has it on disk, else a download. The phone app can do neither.
 */
export const fileActions = (
	workspace: Workspace,
	path: string
): FileAction[] => {
	const act =
		(what: (handle: FileSystemFileHandle) => Promise<void>, failed: string) =>
		() => {
			fileHandle(workspace, path)
				.then(what)
				.catch(() => toast.error(failed));
		};
	if (isMobileApp()) {
		return [];
	}
	if (isComputerApp() && workspace.local) {
		return [
			{
				icon: AppWindowIcon,
				label: "Open in default app",
				run: act(openInApp, "No app on this computer opened the file."),
			},
			{
				icon: FolderOpenIcon,
				label: "Show in folder",
				run: act(showInFolder, "The folder could not be opened."),
			},
		];
	}
	return [
		{
			icon: DownloadIcon,
			label: "Download",
			run: act(
				async (handle) => download(await handle.getFile(), handle.name),
				"The file could not be read."
			),
		},
	];
};

/** The menu of a file's row in the sidebar. */
export function FileMenu({
	anchor,
	onClose,
	path,
	workspace,
}: {
	anchor: MenuAnchor;
	onClose: () => void;
	path: string;
	workspace: Workspace;
}) {
	return (
		<DropdownMenu
			defaultOpen
			modal={false}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
		>
			<DropdownMenuContent
				anchor={anchor}
				className="w-max min-w-48 max-w-[calc(100vw-24px)]"
			>
				{fileActions(workspace, path).map(({ icon: Icon, label, run }) => (
					<DropdownMenuItem
						key={label}
						onClick={() => {
							onClose();
							run();
						}}
					>
						<Icon />
						{label}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
