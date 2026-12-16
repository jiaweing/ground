"use client";

import { type FileKind, fileKindOf } from "@ground/core/files/kinds";
import { cn } from "@ground/ui/lib/utils";
import {
	FileIcon as AnyFileIcon,
	FileSpreadsheetIcon,
	FileTextIcon,
	FileTypeIcon,
	FilmIcon,
	ImageIcon,
	type LucideIcon,
	MusicIcon,
	PresentationIcon,
} from "lucide-react";

const ICONS: Record<FileKind, LucideIcon> = {
	audio: MusicIcon,
	document: FileTypeIcon,
	image: ImageIcon,
	other: AnyFileIcon,
	pdf: FileTextIcon,
	sheet: FileSpreadsheetIcon,
	slides: PresentationIcon,
	text: FileTextIcon,
	video: FilmIcon,
};

/** The icon of a file that is not a page, by its type (docs/design/app-ui.md, Files). */
export function FileIcon({
	className,
	path,
}: {
	className?: string;
	path: string;
}) {
	const Icon = ICONS[fileKindOf(path) ?? "other"];
	return (
		<Icon
			aria-hidden="true"
			className={cn("size-4 shrink-0 text-muted-foreground", className)}
		/>
	);
}
