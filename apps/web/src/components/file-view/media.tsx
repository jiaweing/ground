"use client";

import { useEffect, useState } from "react";
import type { ViewerProps } from "@/components/file-view/viewer";
import { diskMediaUrl } from "@/lib/desktop-folder";

/**
 * An address for the player: straight from the disk in the desktop app, so a
 * long video starts at once, else the file itself.
 */
const useMediaUrl = (
	handle: FileSystemFileHandle,
	onFail: () => void
): string | null => {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		let gone = false;
		let made: string | null = null;
		const load = async () => {
			const disk = await diskMediaUrl(handle);
			if (disk) {
				return disk;
			}
			const file = await handle.getFile();
			if (!gone) {
				made = URL.createObjectURL(file);
			}
			return made;
		};
		load().then(
			(next) => {
				if (!gone) {
					setUrl(next);
				}
			},
			() => {
				if (!gone) {
					onFail();
				}
			}
		);
		return () => {
			gone = true;
			if (made) {
				URL.revokeObjectURL(made);
			}
		};
	}, [handle, onFail]);
	return url;
};

export function VideoView({ handle, name, onFail, onReady }: ViewerProps) {
	const url = useMediaUrl(handle, onFail);
	return url ? (
		<div className="flex min-h-0 flex-1 items-center justify-center pt-(--window-bar,0px) pb-[env(safe-area-inset-bottom)] md:p-6 md:pt-[calc(1.5rem+var(--window-bar,0px))]">
			{/* biome-ignore lint/a11y/useMediaCaption: the user's own file; its captions are inside it */}
			<video
				aria-label={name}
				className="max-h-full max-w-full md:rounded-xl"
				controls
				onError={onFail}
				onLoadedMetadata={onReady}
				playsInline
				preload="metadata"
				src={url}
			/>
		</div>
	) : null;
}

export function AudioView({ handle, name, onFail, onReady }: ViewerProps) {
	const url = useMediaUrl(handle, onFail);
	return url ? (
		<div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-5 pt-(--window-bar,0px) pb-16">
			<p className="max-w-full break-words text-center font-medium text-base">
				{name}
			</p>
			{/* biome-ignore lint/a11y/useMediaCaption: the user's own file */}
			<audio
				aria-label={name}
				className="w-full max-w-md"
				controls
				onError={onFail}
				onLoadedMetadata={onReady}
				preload="metadata"
				src={url}
			/>
		</div>
	) : null;
}
