"use client";

import { Button } from "@ground/ui/components/button";
import { Input } from "@ground/ui/components/input";
import { cn } from "@ground/ui/lib/utils";
import { useEffect, useMemo, useRef, useState } from "react";
import {
	type EmojiEntry,
	type EmojiGroup,
	loadEmoji,
	randomEmoji,
	recentEmoji,
	rememberEmoji,
	savedTone,
	saveTone,
	searchEmoji,
	withTone,
} from "@/lib/emoji";

const HAND = "✋";
const TONE_HANDS = ["✋", "✋🏻", "✋🏼", "✋🏽", "✋🏾", "✋🏿"];
const TONE_NAMES = [
	"Default skin tone",
	"Light skin tone",
	"Medium-light skin tone",
	"Medium skin tone",
	"Medium-dark skin tone",
	"Dark skin tone",
];

const GRID =
	"grid grid-cols-[repeat(auto-fill,minmax(36px,1fr))] justify-items-center pointer-coarse:grid-cols-[repeat(auto-fill,minmax(44px,1fr))]";

const EMOJI_BUTTON =
	"tap flex size-9 items-center justify-center rounded-xl text-[22px] leading-none outline-none hover:bg-accent focus-visible:bg-accent";

/**
 * The page icon picker (docs/design/app-ui.md, Page header): search, recent
 * emoji, then every category, with a skin tone choice. Random, Upload and
 * Remove sit in its header.
 */
export function IconPicker({
	hasIcon,
	onPick,
	onRemove,
	onUpload,
}: {
	hasIcon: boolean;
	onPick: (emoji: string) => void;
	onRemove: () => void;
	onUpload: (file: File) => void;
}) {
	const [groups, setGroups] = useState<EmojiGroup[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [query, setQuery] = useState("");
	const [tone, setTone] = useState(savedTone);
	const [choosingTone, setChoosingTone] = useState(false);
	const [recent] = useState(recentEmoji);
	const file = useRef<HTMLInputElement>(null);

	useEffect(() => {
		let live = true;
		loadEmoji().then(
			(loaded) => {
				if (live) {
					setGroups(loaded);
				}
			},
			() => {
				if (live) {
					setFailed(true);
				}
			}
		);
		return () => {
			live = false;
		};
	}, []);

	const found = useMemo(
		() => (groups ? searchEmoji(groups, query) : []),
		[groups, query]
	);

	const pick = (emoji: string) => {
		rememberEmoji(emoji);
		onPick(emoji);
	};

	const chooseTone = (next: number) => {
		setTone(next);
		saveTone(next);
		setChoosingTone(false);
	};

	const searching = query.trim() !== "";

	return (
		<div className="flex flex-col gap-2">
			<div className="flex items-center gap-1">
				<span className="flex-1 px-1 font-medium text-[13px]">Emoji</span>
				<Button
					className="tap-around relative"
					disabled={!groups}
					onClick={() => groups && pick(randomEmoji(groups, tone))}
					size="xs"
					variant="ghost"
				>
					Random
				</Button>
				<Button
					className="tap-around relative"
					onClick={() => file.current?.click()}
					size="xs"
					variant="ghost"
				>
					Upload
				</Button>
				{hasIcon ? (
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
			<div className="flex items-center gap-1">
				{choosingTone ? (
					<div className="flex h-9 pointer-coarse:h-11 flex-1 items-center justify-between rounded-3xl bg-foreground/5 px-1">
						{TONE_HANDS.map((hand, index) => (
							<button
								aria-label={TONE_NAMES[index]}
								aria-pressed={index === tone}
								className={cn(EMOJI_BUTTON, "size-7 text-lg")}
								key={hand}
								onClick={() => chooseTone(index)}
								type="button"
							>
								{hand}
							</button>
						))}
					</div>
				) : (
					<Input
						aria-label="Search emoji"
						// Opening on a phone should not cover the picker with the keyboard.
						autoFocus={!window.matchMedia("(pointer: coarse)").matches}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							const [first] = found;
							if (event.key === "Enter" && first) {
								event.preventDefault();
								pick(withTone(first, tone));
							}
						}}
						placeholder="Search"
						value={query}
					/>
				)}
				<button
					aria-expanded={choosingTone}
					aria-label="Skin tone"
					className={cn(EMOJI_BUTTON, "shrink-0")}
					onClick={() => setChoosingTone((open) => !open)}
					type="button"
				>
					{TONE_HANDS[tone] ?? HAND}
				</button>
			</div>
			<div className="-mx-1 h-[300px] overflow-y-auto overscroll-contain px-1">
				{failed ? (
					<p className="px-1 py-6 text-center text-muted-foreground">
						The emoji list could not load.
					</p>
				) : null}
				{groups && searching ? (
					<EmojiGrid
						emojis={found}
						label={found.length ? "Results" : "No emoji found"}
						onPick={pick}
						tone={tone}
					/>
				) : null}
				{groups && !searching ? (
					<>
						{recent.length ? (
							<section>
								<GroupLabel>Recent</GroupLabel>
								<div className={GRID}>
									{recent.map((emoji) => (
										<button
											className={EMOJI_BUTTON}
											key={emoji}
											onClick={() => pick(emoji)}
											type="button"
										>
											{emoji}
										</button>
									))}
								</div>
							</section>
						) : null}
						{groups.map((group) => (
							<EmojiGrid
								emojis={group.emojis}
								key={group.id}
								label={group.label}
								onPick={pick}
								tone={tone}
							/>
						))}
					</>
				) : null}
			</div>
		</div>
	);
}

function GroupLabel({ children }: { children: string }) {
	return (
		<h3 className="sticky top-0 z-10 bg-popover px-1 py-1.5 font-medium text-muted-foreground text-xs">
			{children}
		</h3>
	);
}

function EmojiGrid({
	emojis,
	label,
	onPick,
	tone,
}: {
	emojis: EmojiEntry[];
	label: string;
	onPick: (emoji: string) => void;
	tone: number;
}) {
	return (
		// Off-screen categories skip layout and paint until scrolled to.
		<section className="[contain-intrinsic-size:auto_400px] [content-visibility:auto]">
			<GroupLabel>{label}</GroupLabel>
			<div className={GRID}>
				{emojis.map((emoji) => {
					const shown = withTone(emoji, tone);
					return (
						<button
							aria-label={emoji.name}
							className={EMOJI_BUTTON}
							key={emoji.id}
							onClick={() => onPick(shown)}
							title={emoji.name}
							type="button"
						>
							{shown}
						</button>
					);
				})}
			</div>
		</section>
	);
}
