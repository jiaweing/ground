"use client";

import type { NoteMeta } from "@ground/core/files/front-matter";
import {
	type Cover,
	PAGE_COLORS,
	type PageColor,
} from "@ground/core/model/page";
import { Button } from "@ground/ui/components/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@ground/ui/components/popover";
import { cn } from "@ground/ui/lib/utils";
import { CheckIcon, ImageIcon, SmileIcon } from "lucide-react";
import { type PointerEvent, type ReactNode, useRef, useState } from "react";
import { IconPicker } from "@/components/icon-picker";
import { PageIconGlyph, useWorkspaceImage } from "@/components/page-icon";
import { loadEmoji, randomEmoji, savedTone } from "@/lib/emoji";
import { rememberEmoji } from "@/lib/recent";
import type { Workspace } from "@/lib/workspace";

/**
 * The page header (docs/design/app-ui.md, Page header): an optional cover,
 * a rounded banner over the page column, an optional icon, and "Add icon" and
 * "Add cover" above the title. Both are saved in the page's front matter.
 */

export type MetaEdit = (meta: NoteMeta) => NoteMeta;

export const COVER_FILL: Record<PageColor, string> = {
	blue: "bg-page-blue-bg",
	brand: "bg-brand",
	gray: "bg-page-gray-bg",
	green: "bg-page-green-bg",
	orange: "bg-page-orange-bg",
	pink: "bg-page-pink-bg",
	purple: "bg-page-purple-bg",
	red: "bg-page-red-bg",
	yellow: "bg-page-yellow-bg",
};

const COLOR_NAME: Record<PageColor, string> = {
	blue: "Blue",
	brand: "Green",
	gray: "Gray",
	green: "Sage",
	orange: "Orange",
	pink: "Pink",
	purple: "Purple",
	red: "Red",
	yellow: "Yellow",
};

/** Hidden until hover on a mouse; always shown on touch, where there is no hover. */
const HOVER_ONLY =
	"[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:has-aria-expanded:opacity-100";

const GHOST =
	"tap-around relative flex h-7 items-center gap-1.5 rounded-full px-2 text-muted-foreground text-sm outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:bg-foreground/5 focus-visible:text-foreground aria-expanded:bg-foreground/5 [&_svg]:size-4";

const isImage = (file: File): boolean => file.type.startsWith("image/");

const withIcon =
	(icon: string | null): MetaEdit =>
	(meta) => ({ ...meta, icon });

const withCover =
	(cover: Cover | null): MetaEdit =>
	(meta) => ({ ...meta, cover });

const randomColor = (): PageColor =>
	PAGE_COLORS[Math.floor(Math.random() * PAGE_COLORS.length)] ?? "brand";

export function PageCover({
	cover,
	onChange,
	onUpload,
}: {
	cover: Cover;
	onChange: (edit: MetaEdit) => void;
	/** Copies the image into the workspace; resolves to its workspace path. */
	onUpload: (file: File) => Promise<string>;
}) {
	const src = cover.kind === "image" ? cover.src : null;
	const url = useWorkspaceImage(src);
	const [moving, setMoving] = useState<number | null>(null);
	const [picking, setPicking] = useState(false);
	const box = useRef<HTMLDivElement>(null);
	const image = useRef<HTMLImageElement>(null);
	const drag = useRef<{ offset: number; y: number } | null>(null);
	const offset = moving ?? (cover.kind === "image" ? cover.offsetY : 0.5);

	// How far the image reaches past the cover box, which is how far it can move.
	const overflow = (): number => {
		const element = image.current;
		const frame = box.current;
		if (!(element?.naturalWidth && frame)) {
			return 0;
		}
		const height =
			(frame.clientWidth * element.naturalHeight) / element.naturalWidth;
		return Math.max(0, height - frame.clientHeight);
	};

	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		// The Save position and Cancel buttons sit on the cover; their clicks are not drags.
		const onButton = (event.target as Element).closest("button");
		if (moving === null || onButton || event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		drag.current = { offset: moving, y: event.clientY };
	};

	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const start = drag.current;
		if (!start) {
			return;
		}
		const room = overflow();
		if (room === 0) {
			return;
		}
		// Dragging the image down shows more of its top.
		const next = start.offset - (event.clientY - start.y) / room;
		setMoving(Math.min(1, Math.max(0, next)));
	};

	const upload = async (file: File) => {
		if (!isImage(file)) {
			return;
		}
		setPicking(false);
		const path = await onUpload(file);
		onChange(withCover({ kind: "image", offsetY: 0.5, src: path }));
	};

	return (
		<div
			className={cn(
				"group/cover relative h-36 w-full select-none overflow-hidden rounded-3xl md:h-56",
				cover.kind === "color" ? COVER_FILL[cover.color] : "bg-muted",
				moving !== null && "cursor-grab touch-none active:cursor-grabbing"
			)}
			onPointerCancel={() => {
				drag.current = null;
			}}
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={() => {
				drag.current = null;
			}}
			ref={box}
		>
			{url ? (
				// biome-ignore lint/performance/noImgElement: a blob URL from the workspace folder, which next/image cannot load
				<img
					alt=""
					className="size-full object-cover"
					draggable={false}
					height={280}
					ref={image}
					src={url}
					style={{ objectPosition: `center ${offset * 100}%` }}
					width={1440}
				/>
			) : null}
			{moving === null ? null : (
				<span className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-full bg-background/90 px-3 py-1 text-xs">
					Drag the image to reposition
				</span>
			)}
			<div
				className={cn(
					// Top right on a phone, where the icon takes the bottom left and the buttons would reach it.
					"absolute top-2 right-2 flex gap-0.5 rounded-full bg-background/90 p-0.5 transition-opacity duration-100 md:top-auto md:right-3 md:bottom-3",
					moving === null &&
						`${HOVER_ONLY} [@media(hover:hover)]:group-hover/cover:opacity-100`
				)}
			>
				{moving === null ? (
					<>
						<Popover onOpenChange={setPicking} open={picking}>
							<PopoverTrigger
								render={
									<Button
										className="tap-around relative"
										size="xs"
										variant="ghost"
									/>
								}
							>
								Change cover
							</PopoverTrigger>
							<PopoverContent
								align="end"
								className="w-[min(352px,calc(100vw-24px))] gap-3 p-3"
							>
								<CoverPicker
									current={cover}
									onPick={(color) => {
										setPicking(false);
										onChange(withCover({ color, kind: "color" }));
									}}
									onRemove={() => {
										setPicking(false);
										onChange(withCover(null));
									}}
									onUpload={upload}
								/>
							</PopoverContent>
						</Popover>
						{cover.kind === "image" ? (
							<Button
								className="tap-around relative"
								onClick={() => setMoving(cover.offsetY)}
								size="xs"
								variant="ghost"
							>
								Reposition
							</Button>
						) : null}
						<Button
							className="tap-around relative"
							onClick={() => onChange(withCover(null))}
							size="xs"
							variant="ghost"
						>
							Remove
						</Button>
					</>
				) : (
					<>
						<Button
							className="tap-around relative"
							onClick={() => {
								if (cover.kind === "image") {
									const offsetY = Math.round(moving * 1000) / 1000;
									onChange(withCover({ ...cover, offsetY }));
								}
								setMoving(null);
							}}
							size="xs"
							variant="ghost"
						>
							Save position
						</Button>
						<Button
							className="tap-around relative"
							onClick={() => setMoving(null)}
							size="xs"
							variant="ghost"
						>
							Cancel
						</Button>
					</>
				)}
			</div>
		</div>
	);
}

function CoverPicker({
	current,
	onPick,
	onRemove,
	onUpload,
}: {
	current: Cover | null;
	onPick: (color: PageColor) => void;
	onRemove: () => void;
	onUpload: (file: File) => void;
}) {
	const file = useRef<HTMLInputElement>(null);
	return (
		<>
			<div className="flex items-center gap-1">
				<span className="flex-1 px-1 font-medium text-[13px]">Cover</span>
				{current ? (
					<Button
						className="tap-around relative"
						onClick={onRemove}
						size="xs"
						variant="ghost"
					>
						Remove
					</Button>
				) : null}
				<input
					accept="image/*"
					className="hidden"
					onChange={(event) => {
						const chosen = event.target.files?.[0];
						event.target.value = "";
						if (chosen) {
							onUpload(chosen);
						}
					}}
					ref={file}
					type="file"
				/>
			</div>
			<div className="grid grid-cols-3 gap-2">
				{PAGE_COLORS.map((color) => {
					const chosen = current?.kind === "color" && current.color === color;
					return (
						<button
							aria-label={COLOR_NAME[color]}
							aria-pressed={chosen}
							className={cn(
								"flex h-14 items-center justify-center rounded-2xl outline-none transition-opacity hover:opacity-80 focus-visible:opacity-80",
								COVER_FILL[color]
							)}
							key={color}
							onClick={() => onPick(color)}
							title={COLOR_NAME[color]}
							type="button"
						>
							{chosen ? (
								<CheckIcon
									className={cn(
										"size-4",
										color === "brand"
											? "text-brand-foreground"
											: "text-foreground/70"
									)}
								/>
							) : null}
						</button>
					);
				})}
			</div>
			<button
				className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-foreground/5 text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:bg-foreground/10"
				onClick={() => file.current?.click()}
				type="button"
			>
				<ImageIcon className="size-4" />
				Choose an image
			</button>
		</>
	);
}

/**
 * The icon and the add buttons above the title. "Add icon" and "Add cover"
 * pick a random emoji and colour at once, as in Notion; clicking the icon or
 * "Change cover" then picks another.
 */
export function PageHeading({
	children,
	meta,
	onChange,
	onUpload,
	workspace,
}: {
	children: ReactNode;
	meta: NoteMeta;
	onChange: (edit: MetaEdit) => void;
	onUpload: (file: File) => Promise<string>;
	workspace: Workspace;
}) {
	const [picking, setPicking] = useState(false);
	/** Counts openings, so each opens the picker fresh: empty search, current recents. */
	const [opens, setOpens] = useState(0);
	const { cover, icon } = meta;

	const addIcon = async () => {
		const groups = await loadEmoji().catch(() => null);
		const emoji = groups ? randomEmoji(groups, savedTone()) : "📄";
		rememberEmoji(workspace, emoji);
		onChange(withIcon(emoji));
	};

	const uploadIcon = async (file: File) => {
		if (!isImage(file)) {
			return;
		}
		setPicking(false);
		onChange(withIcon(await onUpload(file)));
	};

	return (
		<div className="group/heading">
			{icon ? (
				<Popover
					onOpenChange={(open) => {
						setPicking(open);
						if (open) {
							setOpens((count) => count + 1);
						}
					}}
					open={picking}
				>
					<PopoverTrigger
						render={
							<button
								aria-label="Change icon"
								className={cn(
									// No fill behind the icon: it grows a little under the pointer instead.
									"relative z-10 -ml-1 flex size-16 items-center justify-center outline-none transition-transform duration-150 hover:scale-105 focus-visible:scale-110 active:scale-95 motion-reduce:transition-none md:size-20",
									cover ? "-mt-8 md:-mt-10" : null
								)}
								type="button"
							/>
						}
					>
						<PageIconGlyph
							className="size-14 text-[48px] md:size-[72px] md:text-[62px]"
							icon={icon}
						/>
					</PopoverTrigger>
					<PopoverContent
						align="start"
						className="w-[min(352px,calc(100vw-24px))] gap-0 p-3"
					>
						<IconPicker
							hasIcon
							key={opens}
							onPick={(emoji) => {
								setPicking(false);
								onChange(withIcon(emoji));
							}}
							onRemove={() => {
								setPicking(false);
								onChange(withIcon(null));
							}}
							onUpload={uploadIcon}
							workspace={workspace}
						/>
					</PopoverContent>
				</Popover>
			) : null}
			{icon && cover ? (
				<div className="h-2" />
			) : (
				<div
					className={cn(
						"-ml-2 flex h-7 gap-1 transition-opacity duration-100 [@media(hover:hover)]:group-hover/heading:opacity-100",
						icon ? "mt-1 mb-1" : "mb-2",
						HOVER_ONLY
					)}
				>
					{icon ? null : (
						<button className={GHOST} onClick={addIcon} type="button">
							<SmileIcon />
							Add icon
						</button>
					)}
					{cover ? null : (
						<button
							className={GHOST}
							onClick={() =>
								onChange(withCover({ color: randomColor(), kind: "color" }))
							}
							type="button"
						>
							<ImageIcon />
							Add cover
						</button>
					)}
				</div>
			)}
			{children}
		</div>
	);
}
