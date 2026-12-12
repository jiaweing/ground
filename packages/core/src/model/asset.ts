import { z } from "zod";

export const assetMetaSchema = z.object({
	/** BLAKE3 hash of the bytes, lowercase hex (64 chars). */
	hash: z.string().regex(/^[0-9a-f]{64}$/),
	mime: z.string(),
	/** File name as embedded in Markdown, `![[cover.png]]`. */
	name: z.string().min(1),
	/** Workspace-relative path, readable name, for example `attachments/cover.png`. */
	path: z.string().min(1),
	size: z.number().int().nonnegative(),
});
export type AssetMeta = z.infer<typeof assetMetaSchema>;

export const ATTACHMENTS_DIR = "attachments";
