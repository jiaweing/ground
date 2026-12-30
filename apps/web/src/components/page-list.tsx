"use client";

import { cn } from "@ground/ui/lib/utils";
import {
	type CSSProperties,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	GridTile,
	ListRow,
	NothingInside,
	TreeRow,
	useTree,
} from "@/components/page-row";
import type { Line } from "@/lib/page-rows";
import { branchesPath, titleLeft, wayPath } from "@/lib/tree-lines";

/** A longer list only draws the rows in view, so it opens and scrolls at once. */
const LONG_LIST = 300;
/** Rows drawn above and below the ones in view. */
const ROWS_AROUND = 12;
/** The narrowest tile; the sidebar's width decides how many stand in a row. */
const TILE_WIDTH = 92;

const SCROLLS = /auto|scroll/;

export const scrollerOf = (element: HTMLElement): HTMLElement => {
	let at = element.parentElement;
	while (at && !SCROLLS.test(getComputedStyle(at).overflowY)) {
		at = at.parentElement;
	}
	return at ?? document.documentElement;
};

/** What of the list is drawn: rows `from` to `to`, and the size of a row. */
interface Drawn {
	columns: number;
	from: number;
	height: number;
	to: number;
}

const sameDrawn = (a: Drawn, b: Drawn): boolean =>
	a.columns === b.columns &&
	a.from === b.from &&
	a.height === b.height &&
	a.to === b.to;

/**
 * The rows of the tree or the list, or the tiles of the grid. A long one has
 * each at its own place and draws only those in view.
 */
export function PageList({
	kept,
	lines,
	trail,
}: {
	/** A row that stays while it is out of view: the focused or dragged one. */
	kept: string | null;
	lines: Line[];
	/** The open page and the ones it sits in, top first. */
	trail: readonly string[];
}) {
	const { view } = useTree();
	const grid = view === "grid";
	const long = lines.length > LONG_LIST;
	const listRef = useRef<HTMLUListElement>(null);
	const [drawn, setDrawn] = useState<Drawn>({
		columns: 2,
		from: 0,
		height: 28,
		to: 60,
	});
	const { height } = drawn;
	const columns = grid ? drawn.columns : 1;

	useLayoutEffect(() => {
		const list = listRef.current;
		if (!list) {
			return;
		}
		const scroller = scrollerOf(list);
		const look = () => {
			// All rows have one height; which one depends on the screen.
			const row = list.querySelector("li")?.offsetHeight || 28;
			const next: Drawn = {
				columns: grid
					? Math.max(1, Math.floor(list.clientWidth / TILE_WIDTH))
					: 1,
				from: 0,
				height: row,
				to: Number.POSITIVE_INFINITY,
			};
			if (long) {
				const above =
					scroller.getBoundingClientRect().top -
					list.getBoundingClientRect().top;
				next.from = Math.max(0, Math.floor(above / row) - ROWS_AROUND);
				next.to =
					Math.ceil((above + scroller.clientHeight) / row) + ROWS_AROUND;
			}
			setDrawn((old) => (sameDrawn(old, next) ? old : next));
		};
		look();
		const observer = new ResizeObserver(look);
		observer.observe(scroller);
		observer.observe(list);
		if (long) {
			scroller.addEventListener("scroll", look, { passive: true });
		}
		return () => {
			scroller.removeEventListener("scroll", look);
			observer.disconnect();
		};
	}, [grid, long]);

	const from = long ? drawn.from : 0;
	const to = long ? drawn.to : Number.POSITIVE_INFINITY;
	const styleAt = (index: number): CSSProperties | undefined => {
		if (!long) {
			return;
		}
		const top = Math.floor(index / columns) * height;
		return grid
			? {
					left: `${((index % columns) * 100) / columns}%`,
					top,
					width: `${100 / columns}%`,
				}
			: { top };
	};

	return (
		<div className="relative shrink-0">
			<ul
				className={cn("m-0 list-none p-0", long ? "relative" : grid && "grid")}
				data-columns={columns}
				ref={listRef}
				style={
					long
						? { height: Math.ceil(lines.length / columns) * height }
						: { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }
				}
			>
				{lines.map((line, index) => {
					const { depth, empty, node } = line;
					const row = Math.floor(index / columns);
					if (!(row >= from && row < to) && node.path !== kept) {
						return null;
					}
					const style = styleAt(index);
					if (empty) {
						return (
							<li
								className={style && "absolute inset-x-0"}
								key={`${node.path}:empty`}
								style={style}
							>
								<NothingInside left={titleLeft(depth)} />
							</li>
						);
					}
					if (view === "tree") {
						return <TreeRow key={node.path} line={line} style={style} />;
					}
					const Look = grid ? GridTile : ListRow;
					return <Look key={node.path} node={node} style={style} />;
				})}
			</ul>
			{view === "tree" ? (
				<Branches
					from={from}
					height={height}
					lines={lines}
					to={to}
					trail={trail}
				/>
			) : null}
		</div>
	);
}

/**
 * The lines of the tree: a branch from each open page to what is inside it,
 * and the way down to the open page in green, which draws itself when
 * another page opens.
 */
function Branches({
	from,
	height,
	lines,
	to,
	trail,
}: {
	from: number;
	height: number;
	lines: Line[];
	to: number;
	trail: readonly string[];
}) {
	const branches = useMemo(
		() => branchesPath(lines, height, from, to),
		[lines, height, from, to]
	);
	const way = useMemo(
		() => wayPath(lines, height, trail),
		[lines, height, trail]
	);
	if (!branches) {
		return null;
	}
	return (
		<svg
			aria-hidden="true"
			className="pointer-events-none absolute top-0 left-0 overflow-visible fill-none"
			height={1}
			strokeLinecap="round"
			strokeWidth={1.5}
			width={1}
		>
			<path className="stroke-tree-line" d={branches} />
			{way ? (
				<path
					className="stroke-brand [stroke-dasharray:1] motion-safe:animate-[branch-draw_400ms_cubic-bezier(0.23,1,0.32,1)]"
					d={way}
					key={trail.at(-1)}
					pathLength={1}
				/>
			) : null}
		</svg>
	);
}
