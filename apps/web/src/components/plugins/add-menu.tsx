"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@ground/ui/components/dropdown-menu";
import { ChevronDownIcon, FileArchiveIcon, FolderOpenIcon } from "lucide-react";
import { type RefObject, useEffect, useRef } from "react";
import { GithubMark } from "@/components/github-mark";
import { useCanPickFolder } from "@/components/import-dialog";
import type { PluginPackage } from "@/lib/plugins/package-files";
import { fromFolder, fromZip } from "@/lib/plugins/sources";

/** The ways to add a plugin: a folder (not on phones), a zip or GitHub. */
export function AddMenu({
	adding,
	button,
	disabled,
	onGithub,
	onPick,
}: {
	adding: boolean;
	button: RefObject<HTMLButtonElement | null>;
	disabled: boolean;
	onGithub: () => void;
	onPick: (pack: Promise<PluginPackage>) => void;
}) {
	const canPickFolder = useCanPickFolder();
	const folderInput = useRef<HTMLInputElement>(null);
	const zipInput = useRef<HTMLInputElement>(null);

	// The folder input needs the non-standard attribute React does not type.
	useEffect(() => {
		folderInput.current?.setAttribute("webkitdirectory", "");
	}, []);

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger
					className="tap-h flex h-8 items-center gap-1.5 rounded-full bg-muted px-3 font-medium text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-50"
					disabled={disabled}
					ref={button}
				>
					{adding ? "Adding" : "Add a plugin"}
					<ChevronDownIcon className="size-4 text-muted-foreground" />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-max min-w-44">
					{canPickFolder ? (
						<DropdownMenuItem onClick={() => folderInput.current?.click()}>
							<FolderOpenIcon />
							From a folder
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem onClick={() => zipInput.current?.click()}>
						<FileArchiveIcon />
						From a zip
					</DropdownMenuItem>
					<DropdownMenuItem onClick={onGithub}>
						<GithubMark className="size-4" />
						From GitHub
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<input
				aria-label="Plugin folder"
				className="hidden"
				onChange={(event) => {
					if (event.target.files?.length) {
						onPick(fromFolder([...event.target.files]));
					}
					event.target.value = "";
				}}
				ref={folderInput}
				type="file"
			/>
			<input
				accept=".zip"
				aria-label="Plugin zip"
				className="hidden"
				onChange={(event) => {
					const [file] = event.target.files ?? [];
					if (file) {
						onPick(fromZip(file));
					}
					event.target.value = "";
				}}
				ref={zipInput}
				type="file"
			/>
		</>
	);
}
