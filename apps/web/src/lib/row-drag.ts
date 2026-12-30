import { type RefObject, useEffect, useRef } from "react";
import { type Point, watchDrags } from "@/lib/pointer-drag";

/**
 * Dragging rows onto places in the same view: a card to a board column, a
 * row to a day. A row's element carries `data-drag-row` with its path, a
 * place to drop carries `data-drop` with its key, and buttons inside a card
 * carry `data-no-drag`. While a row is held, the area and the row have
 * `data-dragging` and the place under the pointer has `data-over`, for styles.
 */

/** Styles of a row's element while it is held. */
export const DRAG_CLASS =
	"pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none] data-dragging:opacity-40";

interface Held {
	card: HTMLElement;
	/** From the card's corner to the pointer. */
	grip: Point;
	over: HTMLElement | null;
	path: string;
	picture: HTMLElement | null;
}

const pictureOf = (card: HTMLElement): HTMLElement => {
	const { height, width } = card.getBoundingClientRect();
	const picture = card.cloneNode(true) as HTMLElement;
	for (const node of [picture, ...picture.querySelectorAll("[id]")]) {
		node.removeAttribute("id");
	}
	picture.removeAttribute("data-drag-row");
	picture.setAttribute("aria-hidden", "true");
	picture.inert = true;
	Object.assign(picture.style, {
		boxShadow: "0 8px 24px rgb(0 0 0 / 0.18)",
		height: `${height}px`,
		left: "0",
		margin: "0",
		pointerEvents: "none",
		position: "fixed",
		top: "0",
		width: `${width}px`,
		zIndex: "60",
	});
	document.body.append(picture);
	return picture;
};

const watchRows = (
	area: HTMLElement,
	onDrop: (path: string, key: string) => void
): (() => void) =>
	watchDrags<Held>(area, {
		end: (held, at) => {
			const key = at ? held.over?.dataset.drop : undefined;
			held.picture?.remove();
			held.card.removeAttribute("data-dragging");
			held.over?.removeAttribute("data-over");
			area.removeAttribute("data-dragging");
			if (key !== undefined) {
				onDrop(held.path, key);
			}
		},
		move: (held, { x, y }) => {
			if (held.picture) {
				held.picture.style.transform = `translate(${x - held.grip.x}px, ${y - held.grip.y}px)`;
			}
			const under = document
				.elementFromPoint(x, y)
				?.closest<HTMLElement>("[data-drop]");
			const over = under && area.contains(under) ? under : null;
			if (over !== held.over) {
				held.over?.removeAttribute("data-over");
				over?.setAttribute("data-over", "");
				held.over = over;
			}
		},
		pick: (target) => {
			const card = target.closest<HTMLElement>("[data-drag-row]");
			return card && !target.closest("[data-no-drag]")
				? {
						card,
						grip: { x: 0, y: 0 },
						over: null,
						path: card.dataset.dragRow ?? "",
						picture: null,
					}
				: null;
		},
		start: (held, from) => {
			const rect = held.card.getBoundingClientRect();
			held.grip = { x: from.x - rect.left, y: from.y - rect.top };
			held.picture = pictureOf(held.card);
			held.card.setAttribute("data-dragging", "");
			area.setAttribute("data-dragging", "");
		},
	});

/** Put the ref on the element that holds both the rows and the places. */
export const useRowDrag = (
	onDrop: (path: string, key: string) => void
): RefObject<HTMLDivElement | null> => {
	const area = useRef<HTMLDivElement>(null);
	const latest = useRef(onDrop);
	useEffect(() => {
		latest.current = onDrop;
	});
	useEffect(
		() =>
			area.current
				? watchRows(area.current, (path, key) => latest.current(path, key))
				: undefined,
		[]
	);
	return area;
};
