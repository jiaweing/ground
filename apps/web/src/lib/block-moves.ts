import { dirname, relativePath, resolvePath } from "@ground/core/files/paths";
import type { Block } from "@ground/core/model/content";
import {
	decodeLocalPath,
	encodeLocalPath,
	isExternalUrl,
	isNoteLink,
} from "@ground/markdown/urls";
import { openPage, pageText } from "@/lib/pages";
import {
	hasFile,
	subpageTitles,
	type TreeNode,
	type Workspace,
	writeText,
} from "@/lib/workspace";

/**
 * A link in a block moved from a page in `fromDir` to one in `toDir`, so it
 * still leads where it did. Page links are relative to the page; a file is
 * too when it sits beside the page, else it is found from the top of the
 * workspace or in `attachments/`, from anywhere.
 */
const movedUrl = async (
	workspace: Workspace,
	url: string,
	fromDir: string,
	toDir: string
): Promise<string> => {
	if (url === "" || url.startsWith("#") || isExternalUrl(url)) {
		return url;
	}
	const hashAt = url.indexOf("#");
	const path = hashAt === -1 ? url : url.slice(0, hashAt);
	const hash = hashAt === -1 ? "" : url.slice(hashAt);
	if (path.startsWith("/")) {
		return url;
	}
	const full = resolvePath(fromDir, decodeLocalPath(path));
	if (!(isNoteLink(url) || (await hasFile(workspace, full)))) {
		return url;
	}
	return `${encodeLocalPath(relativePath(toDir, full))}${hash}`;
};

const withMovedUrls = async (
	workspace: Workspace,
	node: Block,
	fromDir: string,
	toDir: string
): Promise<Block> => {
	const copy: Record<string, unknown> = { ...node };
	if (typeof copy.url === "string") {
		copy.url = await movedUrl(workspace, copy.url, fromDir, toDir);
	}
	if (Array.isArray(copy.children)) {
		copy.children = await Promise.all(
			copy.children.map((child: Block) =>
				withMovedUrls(workspace, child, fromDir, toDir)
			)
		);
	}
	return copy as Block;
};

/** An empty paragraph, as an empty page ends with. */
const isBlank = (block: Block): boolean => {
	const node = block as { children?: { text?: unknown }[]; type?: unknown };
	return (
		node.type === "p" &&
		(node.children ?? []).every((child) => child.text === "")
	);
};

/**
 * Adds blocks taken from page `from` to the end of page `to`, links fixed
 * for its folder, and returns the new text of `to`.
 */
export const appendBlocks = async (
	workspace: Workspace,
	from: string,
	to: TreeNode,
	blocks: readonly unknown[]
): Promise<string> => {
	const page = await openPage(workspace, to.path, subpageTitles(to));
	const fromDir = dirname(from);
	const toDir = dirname(to.path);
	const moved =
		fromDir === toDir
			? (blocks as Block[])
			: await Promise.all(
					(blocks as Block[]).map((block) =>
						withMovedUrls(workspace, block, fromDir, toDir)
					)
				);
	const body = [...page.file.value];
	while (body.length > 0 && isBlank(body.at(-1) as Block)) {
		body.pop();
	}
	const text = pageText(page, [...body, ...moved]);
	await writeText(workspace.root, to.path, text);
	return text;
};
