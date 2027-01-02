"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { useLayer } from "@ground/ui/hooks/use-layer";
import { isSwipe, SWIPE_SLOP } from "@ground/ui/lib/swipe";
import { cn } from "@ground/ui/lib/utils";
import { fitOf, type Size, zoomStep } from "@ground/ui/lib/zoom";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	MinusIcon,
	PlusIcon,
	XIcon,
} from "lucide-react";
import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	useCallback,
	useRef,
	useState,
} from "react";

const BUTTON =
	"tap flex size-8 shrink-0 items-center justify-center rounded-full outline-none hover:bg-accent focus-visible:bg-accent aria-disabled:opacity-40";

/** The room around a picture that fits: the close button and the bar stay clear of it. */
const MARGIN: Size = { height: 152, width: 32 };
/** With a caption, which stands above the bar. */
const CAPTION_MARGIN: Size = { height: 216, width: 32 };
const marginOf = (caption: string): Size => (caption ? CAPTION_MARGIN : MARGIN);

/** Dragged down this far, in px, a picture closes on release. */
const CLOSE_DISTANCE = 100;

/** What a click does not close: the picture and the buttons. */
const KEEP = '[data-slot="lightbox-image"], [data-slot="lightbox-control"]';

interface Drag {
	id: number;
	left: number;
	moved: boolean;
	top: number;
	x: number;
	y: number;
}

/**
 * A page's pictures over the whole window, one at a time
 * (docs/design/app-ui.md, Pictures and videos in a page). `src` is the one at
 * `index`, null while it loads. Esc, a click outside the picture or a swipe
 * down closes it; the arrow keys and a swipe go to the next one.
 */
export function Lightbox({
	caption,
	count,
	index,
	onClosed,
	onIndex,
	src,
}: {
	caption: string;
	count: number;
	index: number;
	/** Called once it is closed and gone. */
	onClosed: () => void;
	onIndex: (index: number) => void;
	src: string | null;
}) {
	const popup = useRef<HTMLDivElement>(null);
	const area = useRef<HTMLDivElement | null>(null);
	const drag = useRef<Drag | null>(null);
	/** The press that ends now moved the picture, so it is not a click. */
	const dragged = useRef<boolean>(false);
	const [open, setOpen] = useState(true);
	useLayer(open, () => setOpen(false));
	const [room, setRoom] = useState<Size>({ height: 0, width: 0 });
	const [image, setImage] = useState<Size | null>(null);
	const [failed, setFailed] = useState(false);
	/** Null while the picture fits the window. */
	const [zoom, setZoom] = useState<number | null>(null);
	const [offset, setOffset] = useState({ x: 0, y: 0 });

	const measure = useCallback((element: HTMLDivElement) => {
		area.current = element;
		// The outer size: a scroll bar must not change what fits.
		const observer = new ResizeObserver(() =>
			setRoom({ height: element.offsetHeight, width: element.offsetWidth })
		);
		observer.observe(element);
		return () => {
			observer.disconnect();
			area.current = null;
		};
	}, []);

	const scale = zoom ?? (image ? fitOf(image, room, marginOf(caption)) : 1);

	const go = (direction: -1 | 1) => {
		const next = index + direction;
		if (next < 0 || next >= count) {
			return;
		}
		setZoom(null);
		setImage(null);
		setFailed(false);
		onIndex(next);
	};
	const step = (direction: -1 | 1) => setZoom(zoomStep(scale, direction));

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.ctrlKey || event.metaKey || event.altKey) {
			return;
		}
		const { key } = event;
		if (key === "ArrowLeft" || key === "ArrowRight") {
			event.preventDefault();
			go(key === "ArrowLeft" ? -1 : 1);
		} else if (key === "+" || key === "=" || key === "-") {
			event.preventDefault();
			step(key === "-" ? -1 : 1);
		} else if (key === "0") {
			event.preventDefault();
			setZoom(null);
		}
	};

	const onPointerDown = (event: PointerEvent) => {
		dragged.current = false;
		const target = event.target as Element;
		if (
			event.button !== 0 ||
			!event.isPrimary ||
			target.closest('[data-slot="lightbox-control"]')
		) {
			return;
		}
		drag.current = {
			id: event.pointerId,
			left: area.current?.scrollLeft ?? 0,
			moved: false,
			top: area.current?.scrollTop ?? 0,
			x: event.clientX,
			y: event.clientY,
		};
	};
	const onPointerMove = (event: PointerEvent) => {
		const { current } = drag;
		if (current?.id !== event.pointerId) {
			return;
		}
		const x = event.clientX - current.x;
		const y = event.clientY - current.y;
		if (!current.moved && Math.hypot(x, y) < SWIPE_SLOP) {
			return;
		}
		current.moved = true;
		dragged.current = true;
		if (zoom === null) {
			// A finger moves the picture along the way it goes; a mouse has the keys.
			if (event.pointerType !== "mouse") {
				setOffset(
					Math.abs(x) > Math.abs(y) ? { x, y: 0 } : { x: 0, y: Math.max(0, y) }
				);
			}
		} else if (event.pointerType === "mouse") {
			// A finger scrolls a larger picture by itself.
			area.current?.scrollTo(current.left - x, current.top - y);
		}
	};
	const onPointerUp = (event: PointerEvent) => {
		const { current } = drag;
		drag.current = null;
		setOffset({ x: 0, y: 0 });
		if (!current?.moved || zoom !== null || event.pointerType === "mouse") {
			return;
		}
		const x = event.clientX - current.x;
		const y = event.clientY - current.y;
		if (isSwipe(x, y, "left")) {
			go(1);
		} else if (isSwipe(x, y, "right")) {
			go(-1);
		} else if (y > CLOSE_DISTANCE && y > Math.abs(x)) {
			setOpen(false);
		}
	};
	const onPointerCancel = () => {
		drag.current = null;
		setOffset({ x: 0, y: 0 });
	};
	const onClick = (event: MouseEvent) => {
		const outside = !(event.target as Element).closest(KEEP);
		if (outside && !dragged.current) {
			setOpen(false);
		}
	};

	const moving = offset.x !== 0 || offset.y !== 0;
	return (
		<DialogPrimitive.Root
			onOpenChange={setOpen}
			onOpenChangeComplete={(isOpen) => {
				if (!isOpen) {
					onClosed();
				}
			}}
			open={open}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Popup
					className="fixed inset-0 z-50 select-none bg-background/90 text-foreground outline-none backdrop-blur-xl transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0"
					data-slot="lightbox"
					initialFocus={popup}
					onClick={onClick}
					onKeyDown={onKeyDown}
					onPointerCancel={onPointerCancel}
					onPointerDown={onPointerDown}
					onPointerMove={onPointerMove}
					onPointerUp={onPointerUp}
					ref={popup}
				>
					<DialogPrimitive.Title className="sr-only">
						{caption || "Image"}
					</DialogPrimitive.Title>
					<div
						className={cn(
							"size-full overflow-auto",
							zoom === null ? "touch-pinch-zoom overflow-hidden" : "cursor-grab"
						)}
						data-slot="lightbox-area"
						ref={measure}
					>
						<div className="flex min-h-full w-max min-w-full items-center justify-center">
							{src && !failed ? (
								// biome-ignore lint/performance/noImgElement: a file from the user's folder
								<img
									alt={caption || "Image"}
									className={cn(
										"max-w-none",
										zoom === null && "rounded-xl",
										!moving &&
											"transition-transform duration-150 ease-out motion-reduce:transition-none"
									)}
									data-slot="lightbox-image"
									draggable={false}
									height={image ? image.height * scale : undefined}
									key={index}
									onDoubleClick={() => setZoom(zoom === null ? 1 : null)}
									onError={() => setFailed(true)}
									onLoad={({ currentTarget }) =>
										// A drawing without its own size reports none in some browsers.
										setImage({
											height: currentTarget.naturalHeight || 600,
											width: currentTarget.naturalWidth || 800,
										})
									}
									src={src}
									style={{
										transform: `translate(${offset.x}px, ${offset.y}px)`,
										visibility: image ? undefined : "hidden",
									}}
									width={image ? image.width * scale : undefined}
								/>
							) : null}
							{failed ? (
								<p className="text-muted-foreground text-sm">
									This image cannot be shown.
								</p>
							) : null}
						</div>
					</div>
					<DialogPrimitive.Close
						aria-label="Close"
						className={cn(
							BUTTON,
							"absolute top-[calc(0.75rem+var(--window-bar,0px)+env(safe-area-inset-top))] right-3 bg-popover shadow-float"
						)}
						data-slot="lightbox-control"
					>
						<XIcon className="size-4" />
					</DialogPrimitive.Close>
					<div className="pointer-events-none absolute inset-x-0 bottom-4 flex flex-col items-center gap-3 px-4 pb-[env(safe-area-inset-bottom)]">
						{caption && zoom === null ? (
							<p className="max-w-full truncate text-muted-foreground text-sm">
								{caption}
							</p>
						) : null}
						<div
							aria-label="View"
							className="pointer-events-auto flex h-11 items-center gap-1 rounded-full bg-popover px-1.5 text-popover-foreground text-sm shadow-float"
							data-slot="lightbox-control"
							role="toolbar"
						>
							{count > 1 ? (
								<>
									<button
										aria-disabled={index === 0}
										aria-label="Previous image"
										className={BUTTON}
										onClick={() => go(-1)}
										type="button"
									>
										<ChevronLeftIcon className="size-4" />
									</button>
									<span
										aria-live="polite"
										className="whitespace-nowrap px-1 tabular-nums"
									>
										{index + 1} of {count}
									</span>
									<button
										aria-disabled={index === count - 1}
										aria-label="Next image"
										className={BUTTON}
										onClick={() => go(1)}
										type="button"
									>
										<ChevronRightIcon className="size-4" />
									</button>
								</>
							) : null}
							<button
								aria-label="Zoom out"
								className={BUTTON}
								onClick={() => step(-1)}
								type="button"
							>
								<MinusIcon className="size-4" />
							</button>
							<button
								aria-label="Fit to the window"
								className="tap-h h-8 w-14 rounded-full tabular-nums outline-none hover:bg-accent focus-visible:bg-accent"
								onClick={() => setZoom(null)}
								title="Fit to the window"
								type="button"
							>
								{Math.round(scale * 100)}%
							</button>
							<button
								aria-label="Zoom in"
								className={BUTTON}
								onClick={() => step(1)}
								type="button"
							>
								<PlusIcon className="size-4" />
							</button>
						</div>
					</div>
				</DialogPrimitive.Popup>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}
