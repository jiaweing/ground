"use client";

import { cn } from "@ground/ui/lib/utils";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useState,
} from "react";
import { fileUrl, type Workspace } from "@/lib/workspace";

/**
 * A page icon is an emoji, or a workspace path to an image (docs/format.md,
 * `icon`). Images are read from the folder once and kept as blob URLs.
 */

export const isImageIcon = (icon: string): boolean => icon.includes("/");

const ImageWorkspace = createContext<Workspace | null>(null);

export function PageIconProvider({
	children,
	workspace,
}: {
	children: ReactNode;
	workspace: Workspace | null;
}) {
	return (
		<ImageWorkspace.Provider value={workspace}>
			{children}
		</ImageWorkspace.Provider>
	);
}

const urls = new WeakMap<Workspace, Map<string, Promise<string | null>>>();

/** A blob URL for an image in the workspace, by its workspace path. */
export const workspaceImage = (
	workspace: Workspace,
	src: string
): Promise<string | null> => {
	let known = urls.get(workspace);
	if (!known) {
		known = new Map();
		urls.set(workspace, known);
	}
	let url = known.get(src);
	if (!url) {
		// Attachments get new names rather than being overwritten, so a path keeps its image.
		url = fileUrl(
			workspace,
			"",
			`/${src.split("/").map(encodeURIComponent).join("/")}`
		).catch(() => null);
		known.set(src, url);
	}
	return url;
};

export function useWorkspaceImage(src: string | null): string | null {
	const workspace = useContext(ImageWorkspace);
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		setUrl(null);
		if (!(workspace && src)) {
			return;
		}
		let live = true;
		workspaceImage(workspace, src).then((found) => {
			if (live) {
				setUrl(found);
			}
		});
		return () => {
			live = false;
		};
	}, [workspace, src]);
	return url;
}

/**
 * The icon at a given size: the emoji as text, an image filling the box.
 * `className` sizes the box and the emoji's font.
 */
export function PageIconGlyph({
	className,
	icon,
}: {
	className?: string;
	icon: string;
}) {
	const image = isImageIcon(icon);
	const url = useWorkspaceImage(image ? icon : null);
	if (!image) {
		return (
			<span
				className={cn(
					"flex shrink-0 select-none items-center justify-center leading-none",
					className
				)}
			>
				{icon}
			</span>
		);
	}
	return (
		<span
			className={cn("flex shrink-0 items-center justify-center", className)}
		>
			{url ? (
				// biome-ignore lint/performance/noImgElement: a blob URL from the workspace folder, which next/image cannot load
				<img
					alt=""
					className="size-full rounded-[15%] object-cover"
					draggable={false}
					height={72}
					src={url}
					width={72}
				/>
			) : null}
		</span>
	);
}
