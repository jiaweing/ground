"use client";

import { PptxViewer, RECOMMENDED_ZIP_LIMITS } from "@aiden0z/pptx-renderer";
import { zoomStep } from "@ground/ui/lib/zoom";
import { useEffect, useRef, useState } from "react";
import { FileBar } from "@/components/file-view/file-bar";
import type { ViewerProps } from "@/components/file-view/viewer";
import { openLink } from "@/lib/help";

/** The widest a slide gets at 100%. */
const WIDEST = 1100;
/** The room left and right of a slide. */
const MARGIN = 40;

/** A PowerPoint file as a list of slides: only the ones near the view are drawn. */
export function SlidesView({ handle, onFail, onReady }: ViewerProps) {
	const scroll = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);
	const viewer = useRef<PptxViewer | null>(null);
	const [slide, setSlide] = useState(1);
	const [slides, setSlides] = useState(0);
	const [room, setRoom] = useState(0);
	const [zoom, setZoom] = useState(1);

	useEffect(() => {
		const element = scroll.current;
		const container = list.current;
		if (!(element && container)) {
			return;
		}
		const stop = new AbortController();
		const { signal } = stop;
		const observer = new ResizeObserver(() => setRoom(element.clientWidth));
		observer.observe(element);

		const open = async () => {
			const shown = await PptxViewer.open(await handle.getFile(), container, {
				externalMedia: "block",
				fitMode: "contain",
				lazyMedia: true,
				lazySlides: true,
				listOptions: { batchSize: 4, initialSlides: 4, windowed: true },
				onSlideChange: (index) => setSlide(index + 1),
				pdfjs: false,
				scrollContainer: element,
				signal,
				zipLimits: RECOMMENDED_ZIP_LIMITS,
			});
			if (signal.aborted) {
				shown.destroy();
				return;
			}
			viewer.current = shown;
			setSlides(shown.slideCount);
			onReady();
		};
		open().catch(() => {
			if (!signal.aborted) {
				onFail();
			}
		});

		element.addEventListener(
			"click",
			(event) => {
				const href = (event.target as Element)
					.closest("a[href]")
					?.getAttribute("href");
				if (href) {
					event.preventDefault();
					event.stopPropagation();
					openLink(href);
				}
			},
			{ capture: true, signal }
		);
		return () => {
			stop.abort();
			observer.disconnect();
			viewer.current?.destroy();
			viewer.current = null;
		};
	}, [handle, onFail, onReady]);

	// A slide is as wide as its list, so the list carries the zoom.
	const width = Math.max(0, Math.min(WIDEST, room - MARGIN)) * zoom;
	return (
		<div className="relative min-h-0 flex-1 bg-muted dark:bg-background">
			<div
				className="absolute inset-0 overflow-auto"
				data-slot="file-scroll"
				ref={scroll}
			>
				<div className="flex w-max min-w-full justify-center px-5 pt-5 pb-20">
					<div
						className="text-black leading-normal"
						ref={list}
						style={{ width: width || `calc(100vw - ${MARGIN}px)` }}
					/>
				</div>
			</div>
			{slides > 0 ? (
				<FileBar
					onFit={() => setZoom(1)}
					onPage={(next) => {
						viewer.current?.goToSlide(next - 1).catch(() => undefined);
					}}
					onZoom={(direction) => setZoom(zoomStep(zoom, direction))}
					page={slide}
					pages={slides}
					zoom={zoom}
				/>
			) : null}
		</div>
	);
}
