"use client";

import { Button } from "@ground/ui/components/button";
import { Input } from "@ground/ui/components/input";
import { cn } from "@ground/ui/lib/utils";
import { XIcon } from "lucide-react";
import {
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { UndoLine } from "@/components/picker-parts";
import { useForget, useMemory } from "@/hooks/use-memory";
import { isUndo } from "@/hooks/use-picker";
import {
	type EmojiEntry,
	type EmojiGroup,
	loadEmoji,
	randomEmoji,
	savedTone,
	saveTone,
	searchEmoji,
	withTone,
} from "@/lib/emoji";
import { type Spot, stepFrom } from "@/lib/emoji-grid";
import { EMOJI, memoryOf, rememberEmoji } from "@/lib/recent";
import type { Workspace } from "@/lib/workspace";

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

/** One in a grid stops below the group's name, which stays on top. */
const IN_GRID = cn(EMOJI_BUTTON, "scroll-mt-9");

const RECENT_SHOWN = 18;
const ARROWS = new Set(["ArrowDown", "ArrowLeft", "ArrowRight", "ArrowUp"]);

const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

/** The buttons of every grid under `root`, grid by grid. */
const gridsIn = (root: HTMLElement | null): HTMLButtonElement[][] =>
	[...(root?.querySelectorAll("[data-emoji-grid]") ?? [])].map((grid) => [
		...grid.querySelectorAll("button"),
	]);

/** How many emoji the grid around `button` has in a row. */
const columnsAt = (button: HTMLElement): number =>
	button.parentElement
		? getComputedStyle(button.parentElement).gridTemplateColumns.split(" ")
				.length
		: 1;

/**
 * The page icon picker (docs/design/app-ui.md, Page header): search, recent
 * emoji, then every category, with a skin tone choice. Random, Upload and
 * Remove sit in its header. Arrow keys move through the emoji, Delete takes
 * one out of recent and Ctrl or ⌘ + Z brings it back.
 */
export function IconPicker({
	hasIcon,
	onPick,
	onRemove,
	onUpload,
	workspace,
}: {
	hasIcon: boolean;
	onPick: (emoji: string) => void;
	onRemove: () => void;
	onUpload: (file: File) => void;
	/** Whose recent emoji these are. */
	workspace: Workspace;
}) {
	const [groups, setGroups] = useState<EmojiGroup[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [query, setQuery] = useState("");
	const [tone, setTone] = useState(savedTone);
	const [choosingTone, setChoosingTone] = useState(false);
	/** A press on a recent emoji removes it. */
	const [editing, setEditing] = useState(false);
	const memory = memoryOf(workspace);
	const { recent } = useMemory(memory, EMOJI);
	const { forget, note } = useForget(memory);
	const file = useRef<HTMLInputElement>(null);
	const search = useRef<HTMLInputElement>(null);
	const grids = useRef<HTMLDivElement>(null);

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
		() => (groups ? searchEmoji(groups, query, recent) : []),
		[groups, query, recent]
	);

	const pick = (emoji: string) => {
		rememberEmoji(workspace, emoji);
		onPick(emoji);
	};

	const chooseTone = (next: number) => {
		setTone(next);
		saveTone(next);
		setChoosingTone(false);
	};

	const searching = query.trim() !== "";

	/** Back to the search; on a phone that would open the keyboard. */
	const focusSearch = () => {
		if (!isTouch()) {
			search.current?.focus();
		}
	};

	const remove = (emoji: string) => {
		const at = recent.indexOf(emoji);
		flushSync(() => forget(EMOJI, `Removed ${emoji}`, emoji));
		// The button went with the emoji: its neighbour takes the focus.
		const left =
			grids.current?.querySelectorAll<HTMLButtonElement>(
				'[data-emoji-grid="recent"] button'
			) ?? [];
		const next = left[at] ?? left[at - 1];
		if (next) {
			next.focus();
		} else {
			focusSearch();
		}
	};

	const clear = () => {
		flushSync(() => {
			setEditing(false);
			forget(EMOJI, "Cleared recent emoji");
		});
		focusSearch();
	};

	const undo = () => {
		if (note?.undo) {
			const isOnButton = document.activeElement?.closest("[role='status']");
			flushSync(note.undo);
			if (isOnButton) {
				focusSearch();
			}
		}
	};

	const move = (event: KeyboardEvent, from: HTMLButtonElement) => {
		const all = gridsIn(grids.current);
		const grid = all.findIndex((each) => each.includes(from));
		const buttons = all[grid];
		if (!buttons) {
			return;
		}
		event.preventDefault();
		const spot: Spot = { at: buttons.indexOf(from), grid };
		const to = stepFrom(
			all.map(({ length }) => length),
			columnsAt(from),
			spot,
			event.key
		);
		if (to) {
			all[to.grid]?.[to.at]?.focus();
		} else {
			search.current?.focus();
		}
	};

	const onKeyDown = (event: KeyboardEvent) => {
		const { target } = event;
		if (query === "" && note?.undo && isUndo(event)) {
			event.preventDefault();
			undo();
			return;
		}
		if (!(target instanceof HTMLButtonElement)) {
			return;
		}
		if (ARROWS.has(event.key)) {
			move(event, target);
		} else if (event.key === "Delete" && target.dataset.recent) {
			event.preventDefault();
			remove(target.dataset.recent);
		}
	};

	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: the keys of the buttons inside it bubble up here
		<fieldset
			aria-label="Page icon"
			className="flex min-w-0 flex-col gap-2"
			onKeyDown={onKeyDown}
		>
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
						autoFocus={!isTouch()}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							const [first] = found;
							if (event.key === "Enter" && first) {
								event.preventDefault();
								pick(withTone(first, tone));
							}
							if (event.key === "ArrowDown") {
								event.preventDefault();
								gridsIn(grids.current)[0]?.[0]?.focus();
							}
						}}
						placeholder="Search"
						ref={search}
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
			{/* The undo line takes its room from the list: taller, a phone would hide it. */}
			<div className="flex h-[300px] flex-col">
				<div
					className="-mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1"
					ref={grids}
				>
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
									<GroupLabel label="Recent">
										<Button
											aria-pressed={editing}
											className="tap-around relative"
											onClick={() => setEditing((now) => !now)}
											size="xs"
											variant="ghost"
										>
											{editing ? "Done" : "Edit"}
										</Button>
										<Button
											className="tap-around relative"
											onClick={clear}
											size="xs"
											variant="ghost"
										>
											Clear
										</Button>
									</GroupLabel>
									<div className={GRID} data-emoji-grid="recent">
										{recent.slice(0, RECENT_SHOWN).map((emoji) => (
											<button
												aria-label={editing ? `Remove ${emoji}` : undefined}
												className={cn(IN_GRID, "relative")}
												data-recent={emoji}
												key={emoji}
												onClick={() => (editing ? remove(emoji) : pick(emoji))}
												type="button"
											>
												{emoji}
												{editing ? (
													<span className="absolute top-0.5 pointer-coarse:top-1 right-0 flex size-4 items-center justify-center rounded-full bg-foreground text-background">
														<XIcon className="size-3" />
													</span>
												) : null}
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
				<UndoLine className="px-1 pt-1 pb-0" note={note} onUndo={undo} />
			</div>
		</fieldset>
	);
}

/** The name of a group, with its buttons at the end. */
function GroupLabel({
	children,
	label,
}: {
	children?: ReactNode;
	label: string;
}) {
	return (
		<div className="sticky top-0 z-10 flex h-7 items-center gap-1 bg-popover px-1 text-muted-foreground">
			<h3 className="flex-1 font-medium text-xs">{label}</h3>
			{children}
		</div>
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
			<GroupLabel label={label} />
			<div className={GRID} data-emoji-grid="">
				{emojis.map((emoji) => {
					const shown = withTone(emoji, tone);
					return (
						<button
							aria-label={emoji.name}
							className={IN_GRID}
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
