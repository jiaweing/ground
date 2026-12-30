"use client";

import { fitOf, type Size, zoomStep } from "@ground/ui/lib/zoom";
import { useEffect, useRef, useState } from "react";
import { FileBar } from "@/components/file-view/file-bar";
import { barRoom, type ViewerProps } from "@/components/file-view/viewer";

/** The room around a picture that fits the window. */
const MARGIN: Size = { height: 48, width: 48 };

/** A picture that fits the window; the bar or a double click shows it larger. */
export function ImageView({ handle, name, onFail, onReady }: ViewerProps) {
	const area = useRef<HTMLDivElement>(null);
	const [url, setUrl] = useState<string | null>(null);
	const [image, setImage] = useState<Size | null>(null);
	const [room, setRoom] = useState<Size>({ height: 0, width: 0 });
	/** Null while the picture fits the window. */
	const [zoom, setZoom] = useState<number | null>(null);

	useEffect(() => {
		let gone = false;
		let made: string | null = null;
		handle.getFile().then(
			(file) => {
				if (!gone) {
					made = URL.createObjectURL(file);
					setUrl(made);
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

	useEffect(() => {
		const element = area.current;
		if (!element) {
			return;
		}
		// The outer size: a scroll bar must not change what fits. Less the part
		// under the desktop title bar.
		const observer = new ResizeObserver(() =>
			setRoom({
				height: element.offsetHeight - barRoom(element),
				width: element.offsetWidth,
			})
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	const scale = zoom ?? (image ? fitOf(image, room, MARGIN) : 1);
	return (
		<>
			<div
				className="min-h-0 flex-1 overflow-auto"
				data-slot="file-scroll"
				ref={area}
			>
				<div className="flex min-h-full w-max min-w-full items-center justify-center">
					{url ? (
						// biome-ignore lint/performance/noImgElement: a file from the user's folder
						// biome-ignore lint/a11y/noNoninteractiveElementInteractions: the bar has the same zoom as buttons
						<img
							alt={name}
							className="max-w-none"
							draggable={false}
							height={image ? image.height * scale : undefined}
							onDoubleClick={() => setZoom(zoom === null ? 1 : null)}
							onError={onFail}
							onLoad={({ currentTarget }) => {
								// A drawing without its own size reports none in some browsers.
								setImage({
									height: currentTarget.naturalHeight || 600,
									width: currentTarget.naturalWidth || 800,
								});
								onReady();
							}}
							src={url}
							style={image ? undefined : { visibility: "hidden" }}
							width={image ? image.width * scale : undefined}
						/>
					) : null}
				</div>
			</div>
			{image ? (
				<FileBar
					onFit={() => setZoom(null)}
					onZoom={(direction) => setZoom(zoomStep(scale, direction))}
					zoom={scale}
				/>
			) : null}
		</>
	);
}
