import { KEYS, type TElement } from "platejs";

const isElement = (node: unknown): node is TElement =>
	typeof node === "object" && node !== null && "children" in node;

/** Every picture of a page with an address, from top to bottom, also inside other blocks. */
export const pageImages = (nodes: readonly unknown[]): TElement[] =>
	nodes
		.filter(isElement)
		.flatMap((node) =>
			node.type === KEYS.img && typeof node.url === "string" && node.url
				? [node]
				: pageImages(node.children)
		);

/** The caption of a picture or file block, as plain text. */
export const captionOf = (element: TElement): string => {
	const { caption } = element;
	if (!Array.isArray(caption)) {
		return "";
	}
	return caption
		.map((node) =>
			typeof node === "object" && node && "text" in node
				? String(node.text)
				: ""
		)
		.join("");
};
