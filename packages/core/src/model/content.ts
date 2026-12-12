/**
 * The Plate (Slate) value stored in each page's `content` shared type.
 * Block types and attributes are defined by the editor and `@ground/markdown`;
 * core treats them as opaque JSON and only relies on this shape.
 */
export interface TextLeaf {
	text: string;
	[mark: string]: unknown;
}

export interface Block {
	children: ContentNode[];
	type?: string;
	[attribute: string]: unknown;
}

export type ContentNode = Block | TextLeaf;

/** A page body: the top-level blocks. */
export type PageValue = Block[];

export const isTextLeaf = (node: ContentNode): node is TextLeaf =>
	typeof (node as TextLeaf).text === "string" &&
	!Array.isArray((node as Block).children);

/** Plain text of a value, blocks joined by newlines. Used by search and previews. */
export const valueToPlainText = (value: PageValue): string => {
	const parts: string[] = [];
	const walk = (node: ContentNode): string => {
		if (isTextLeaf(node)) {
			return node.text;
		}
		return node.children.map(walk).join("");
	};
	for (const block of value) {
		parts.push(walk(block));
	}
	return parts.join("\n");
};
