"use client";

import { type FileKind, fileKindOf } from "@ground/core/files/kinds";
import { FileIcon } from "@ground/editor/react/file-icon";
import { LoaderCircleIcon } from "lucide-react";
import { type ComponentType, useCallback, useEffect, useState } from "react";
import { fileActions } from "@/components/file-menu";
import type { ViewerProps } from "@/components/file-view/viewer";
import { SecondaryButton } from "@/components/secondary-button";
import { fileHandle, type Workspace } from "@/lib/workspace";

type Viewer = ComponentType<ViewerProps>;

/** Each viewer loads the first time a file of its kind opens. */
const VIEWERS: Partial<Record<FileKind, () => Promise<Viewer>>> = {
	audio: () => import("./media").then((module) => module.AudioView),
	document: () => import("./word").then((module) => module.WordView),
	image: () => import("./image").then((module) => module.ImageView),
	pdf: () => import("./pdf").then((module) => module.PdfView),
	sheet: () => import("./sheet").then((module) => module.SheetView),
	slides: () => import("./slides").then((module) => module.SlidesView),
	text: () => import("./text").then((module) => module.TextView),
	video: () => import("./media").then((module) => module.VideoView),
};

/**
 * A file that is not a page, open where a page would be (docs/design/app-ui.md,
 * Files). It is read only. A file Ground cannot show offers the same actions
 * as its menu.
 */
export function FileView({
	path,
	workspace,
}: {
	path: string;
	workspace: Workspace;
}) {
	const load = VIEWERS[fileKindOf(path) ?? "other"];
	const [open, setOpen] = useState<{
		handle: FileSystemFileHandle;
		Viewer: Viewer;
	} | null>(null);
	const [state, setState] = useState<"failed" | "loading" | "ready">("loading");
	const onFail = useCallback(() => setState("failed"), []);
	const onReady = useCallback(() => setState("ready"), []);

	useEffect(() => {
		if (!load) {
			return;
		}
		let gone = false;
		Promise.all([fileHandle(workspace, path), load()]).then(
			([handle, Viewer]) => {
				if (!gone) {
					setOpen({ handle, Viewer });
				}
			},
			() => {
				if (!gone) {
					setState("failed");
				}
			}
		);
		return () => {
			gone = true;
		};
	}, [load, path, workspace]);

	const name = path.slice(path.lastIndexOf("/") + 1);
	if (!load || state === "failed") {
		return (
			<FileCard
				message={
					load
						? "This file could not be opened."
						: "Ground does not show this type of file."
				}
				name={name}
				path={path}
				workspace={workspace}
			/>
		);
	}
	return (
		<div
			className="relative flex min-h-0 flex-1 flex-col"
			data-slot="file-view"
			data-state={state}
		>
			{open ? (
				<open.Viewer
					handle={open.handle}
					name={name}
					onFail={onFail}
					onReady={onReady}
				/>
			) : null}
			{state === "loading" ? (
				<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
					<LoaderCircleIcon
						aria-label="Opening"
						className="size-5 animate-spin text-muted-foreground"
					/>
				</div>
			) : null}
		</div>
	);
}

function FileCard({
	message,
	name,
	path,
	workspace,
}: {
	message: string;
	name: string;
	path: string;
	workspace: Workspace;
}) {
	return (
		<div
			className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-5 pb-16 text-center"
			data-slot="file-view"
			data-state="card"
		>
			<FileIcon className="size-8 text-muted-foreground" path={path} />
			<div className="flex max-w-full flex-col gap-1">
				<p className="break-words font-medium text-base">{name}</p>
				<p className="text-muted-foreground text-sm">{message}</p>
			</div>
			<div className="flex flex-wrap justify-center gap-2">
				{fileActions(workspace, path).map(({ label, run }) => (
					<SecondaryButton key={label} onClick={run}>
						{label}
					</SecondaryButton>
				))}
			</div>
		</div>
	);
}
