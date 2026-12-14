"use client";

/*
 * Text Morph, from beUI (https://beui.dev, https://github.com/starc007/ui-components),
 * used by the download button. Reformatted for this repository's lint rules.
 *
 * MIT License
 *
 * Copyright (c) 2026 Saurabh Chauhan
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { cn } from "@ground/ui/lib/utils";
import {
	AnimatePresence,
	animate,
	motion,
	useReducedMotion,
} from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
export const EASE_IN = [0.55, 0, 1, 0.45] as const;

/** Press feedback on buttons and other tappable surfaces. */
export const SPRING_PRESS = {
	damping: 30,
	mass: 0.6,
	stiffness: 500,
	type: "spring",
} as const;

/** Content swaps: label and icon slots trading places inside a control. */
export const SPRING_SWAP = {
	damping: 30,
	mass: 0.55,
	stiffness: 460,
	type: "spring",
} as const;

/** Shared-layout glides between positions. */
const SPRING_LAYOUT = {
	damping: 32,
	mass: 0.6,
	stiffness: 360,
	type: "spring",
} as const;

/** Critically damped fills: they follow the value and never rebound. */
export const SPRING_GLIDE = {
	damping: 50,
	mass: 0.5,
	stiffness: 700,
} as const;

interface Glyph {
	char: string;
	id: number;
}

interface Morph {
	/** For each new glyph, the kept neighbour it travels in with. */
	enterAnchor: Map<number, number>;
	/** Arrival order of new glyphs, left to right. */
	enterOrder: Map<number, number>;
	glyphs: Glyph[];
	/** For each leaving glyph, the kept neighbour it rides out with. */
	leaveAnchor: Map<number, number>;
	/** Departure order of leaving glyphs, last letter first. */
	leaveOrder: Map<number, number>;
	nextId: number;
	text: string;
}

// Letters arrive one at a time and spring up into place.
const SPRING_LETTER = {
	damping: 22,
	mass: 0.6,
	stiffness: 520,
	type: "spring",
} as const;
const STAGGER_IN = 0.035;
const STAGGER_OUT = 0.02;
const RISE = 8;
const FADE_IN = { duration: 0.16, ease: EASE_OUT } as const;
const FADE_OUT = { duration: 0.12, ease: EASE_OUT } as const;
const MIN_SHIFT = 0.5;

/** The LCS length table of two lists, `(a.length + 1) * (b.length + 1)`. */
const lcsTable = (a: string[], b: string[]): Uint16Array => {
	const cols = b.length + 1;
	const table = new Uint16Array((a.length + 1) * cols);
	for (let i = a.length - 1; i >= 0; i -= 1) {
		for (let j = b.length - 1; j >= 0; j -= 1) {
			table[i * cols + j] =
				a[i] === b[j]
					? (table[(i + 1) * cols + j + 1] ?? 0) + 1
					: Math.max(
							table[(i + 1) * cols + j] ?? 0,
							table[i * cols + j + 1] ?? 0
						);
		}
	}
	return table;
};

/** Index pairs (old, new) of the longest common subsequence of two lists. */
const lcsPairs = (a: string[], b: string[]): [number, number][] => {
	const cols = b.length + 1;
	const table = lcsTable(a, b);
	const pairs: [number, number][] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			pairs.push([i, j]);
			i += 1;
			j += 1;
		} else if (
			(table[(i + 1) * cols + j] ?? 0) >= (table[i * cols + j + 1] ?? 0)
		) {
			i += 1;
		} else {
			j += 1;
		}
	}
	return pairs;
};

/** The nearest id in `ids` that is kept, searching one way first and then the other. */
const nearestKept = (
	index: number,
	ids: number[],
	kept: Set<number>,
	forwardFirst: boolean
): number | undefined => {
	const find = (list: number[]) => list.find((id) => kept.has(id));
	const after = ids.slice(index + 1);
	const before = ids.slice(0, index).reverse();
	return forwardFirst
		? (find(after) ?? find(before))
		: (find(before) ?? find(after));
};

const firstMorph = (text: string): Morph => {
	const glyphs = Array.from(text, (char, id) => ({ char, id }));
	return {
		enterAnchor: new Map(),
		enterOrder: new Map(),
		glyphs,
		leaveAnchor: new Map(),
		leaveOrder: new Map(),
		nextId: glyphs.length,
		text,
	};
};

const anchorsOf = (
	ids: number[],
	kept: Set<number>,
	forwardFirst: boolean
): Map<number, number> => {
	const anchors = new Map<number, number>();
	for (const [index, id] of ids.entries()) {
		if (!kept.has(id)) {
			const anchor = nearestKept(index, ids, kept, forwardFirst);
			if (anchor !== undefined) {
				anchors.set(id, anchor);
			}
		}
	}
	return anchors;
};

/**
 * Pairs the old glyphs with the new string by their longest common
 * subsequence: paired glyphs keep their id (and their element), the rest
 * leave or arrive, each tied to the nearest glyph that stays.
 */
const nextMorph = (previous: Morph, text: string): Morph => {
	const chars = Array.from(text);
	const pairs = lcsPairs(
		previous.glyphs.map((glyph) => glyph.char),
		chars
	);
	const reuse = new Map(
		pairs.map(([before, after]) => [after, previous.glyphs[before]?.id ?? -1])
	);
	let { nextId } = previous;
	const glyphs: Glyph[] = [];
	for (const [index, char] of chars.entries()) {
		let id = reuse.get(index);
		if (id === undefined) {
			id = nextId;
			nextId += 1;
		}
		glyphs.push({ char, id });
	}
	const kept = new Set(reuse.values());
	const oldIds = previous.glyphs.map((glyph) => glyph.id);
	const newIds = glyphs.map((glyph) => glyph.id);
	const enterOrder = new Map(
		newIds.filter((id) => !kept.has(id)).map((id, order) => [id, order])
	);
	const leaveOrder = new Map(
		oldIds
			.filter((id) => !kept.has(id))
			.reverse()
			.map((id, order) => [id, order])
	);
	return {
		enterAnchor: anchorsOf(newIds, kept, false),
		enterOrder,
		glyphs,
		leaveAnchor: anchorsOf(oldIds, kept, true),
		leaveOrder,
		nextId,
		text,
	};
};

/** The x a glyph is drawn at right now, mid-slide included. */
const drawnX = (el: HTMLElement): number => {
	const { transform } = getComputedStyle(el);
	return transform && transform !== "none"
		? new DOMMatrixReadOnly(transform).m41
		: 0;
};

/** Each glyph's layout x inside the root, transforms excluded. */
const measure = (
	root: HTMLElement,
	glyphs: Glyph[],
	nodes: Map<number, HTMLSpanElement>
): Map<number, number> => {
	const origin = root.getBoundingClientRect().left;
	const next = new Map<number, number>();
	for (const glyph of glyphs) {
		const el = nodes.get(glyph.id);
		if (el) {
			next.set(glyph.id, el.getBoundingClientRect().left - origin - drawnX(el));
		}
	}
	return next;
};

/**
 * Slides each glyph from where it was drawn to its new place: kept glyphs
 * spring over, new ones travel in with their anchor, leaving ones ride theirs out.
 */
const slide = (
	morph: Morph,
	before: Map<number, number>,
	next: Map<number, number>,
	nodes: Map<number, HTMLSpanElement>
) => {
	const travel = (id: number) => {
		const from = before.get(id);
		const to = next.get(id);
		return from === undefined || to === undefined ? 0 : to - from;
	};
	for (const glyph of morph.glyphs) {
		const el = nodes.get(glyph.id);
		if (!el) {
			continue;
		}
		const anchor = morph.enterAnchor.get(glyph.id);
		let from = 0;
		if (before.has(glyph.id)) {
			// Kept: jump back to where it is drawn, then spring to the new place.
			from = drawnX(el) - travel(glyph.id);
		} else if (anchor !== undefined) {
			// New: start where its anchor came from and travel in with it.
			from = -travel(anchor);
		}
		if (Math.abs(from) > MIN_SHIFT) {
			animate(el, { x: [from, 0] }, SPRING_LAYOUT);
		}
	}
	// Leaving: popLayout has pinned them where they were; ride the anchor out.
	for (const [id, anchor] of morph.leaveAnchor) {
		const el = nodes.get(id);
		const shift = travel(anchor);
		if (el && Math.abs(shift) > MIN_SHIFT) {
			animate(el, { x: drawnX(el) + shift }, SPRING_LAYOUT);
		}
	}
};

/**
 * Morphs one string into another. Letters the two strings share glide on a
 * spring to their new place; letters that leave ride out with their nearest
 * neighbour that stays; new letters grow in; the box springs to the new width.
 */
export function TextMorph({
	children: text,
	className,
}: {
	/** The text to show. Changing it morphs from the previous string. */
	children: string;
	className?: string;
}) {
	const reduce = Boolean(useReducedMotion());
	const [morph, setMorph] = useState(() => firstMorph(text));
	// The next morph is derived during render, so the new glyphs and their ids
	// land in the same commit as the text.
	let current = morph;
	if (morph.text !== text) {
		current = nextMorph(morph, text);
		setMorph(current);
	}

	const rootRef = useRef<HTMLSpanElement>(null);
	const nodes = useRef(new Map<number, HTMLSpanElement>());
	// Each glyph's layout x inside the root from the last commit, transforms excluded.
	const layout = useRef(new Map<number, number>());
	const [width, setWidth] = useState<number | null>(null);

	useLayoutEffect(() => {
		const root = rootRef.current;
		if (!root) {
			return;
		}
		const next = measure(root, current.glyphs, nodes.current);
		const before = layout.current;
		layout.current = next;
		setWidth(root.offsetWidth);
		if (!reduce && before.size > 0) {
			slide(current, before, next, nodes.current);
		}
	}, [current, reduce]);

	return (
		<motion.span
			animate={width === null ? undefined : { width }}
			className={cn("inline-block whitespace-pre", className)}
			initial={false}
			transition={reduce ? { duration: 0 } : SPRING_SWAP}
		>
			<span className="sr-only">{text}</span>
			<span
				aria-hidden="true"
				className="relative inline-flex whitespace-pre"
				ref={rootRef}
			>
				<AnimatePresence custom={current} initial={false} mode="popLayout">
					{current.glyphs.map((glyph) => (
						<motion.span
							animate="shown"
							className="inline-block"
							custom={current}
							exit="gone"
							initial="enter"
							key={glyph.id}
							ref={(node: HTMLSpanElement | null) => {
								if (node) {
									nodes.current.set(glyph.id, node);
								} else {
									nodes.current.delete(glyph.id);
								}
							}}
							variants={{
								enter: { opacity: 0, y: reduce ? 0 : RISE },
								gone: (state: Morph) => {
									const delay = reduce
										? 0
										: (state.leaveOrder.get(glyph.id) ?? 0) * STAGGER_OUT;
									return {
										opacity: 0,
										transition: {
											opacity: { ...FADE_OUT, delay },
											y: { ...SPRING_LETTER, delay },
										},
										y: reduce ? 0 : RISE,
									};
								},
								shown: (state: Morph) => {
									const delay = reduce
										? 0
										: (state.enterOrder.get(glyph.id) ?? 0) * STAGGER_IN;
									return {
										opacity: 1,
										transition: {
											opacity: { ...FADE_IN, delay },
											y: { ...SPRING_LETTER, delay },
										},
										y: 0,
									};
								},
							}}
						>
							{glyph.char}
						</motion.span>
					))}
				</AnimatePresence>
			</span>
		</motion.span>
	);
}
