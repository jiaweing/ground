import { attachmentFileName, isReservedName } from "@ground/core/files/names";
import { assetMetaSchema } from "@ground/core/model/asset";
import { isValidId } from "@ground/core/model/ids";
import { hasHiddenChars, stripHiddenChars } from "@ground/core/text/hidden";
import { z } from "zod";
import {
	MAX_ASSET_BYTES,
	MAX_DEVICE_NAME,
	MAX_TICKET_LENGTH,
} from "./constants";

/** An endpoint id: the hex of a 32-byte ed25519 public key. */
export const endpointIdSchema = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * A device's name as shown to the user: hidden characters dropped, then trimmed, then measured,
 * so a name made only of zero-width characters is refused as empty.
 */
export const deviceNameSchema = z
	.string()
	.overwrite(stripHiddenChars)
	.trim()
	.min(1)
	.max(MAX_DEVICE_NAME);

export const ticketSchema = z.string().min(1).max(MAX_TICKET_LENGTH);

/** Page and database ids, with the charset core accepts from files. */
export const docIdSchema = z.string().refine(isValidId, "Invalid doc id");

const MAX_FILE_NAME = 255;
/** Folder separators and what Windows refuses; hidden characters are checked separately. */
const UNSAFE_NAME = /[/\\:*?"<>|]/;
/** Windows drops a trailing dot or space, so `a.png.` would land on `a.png`. */
const TRAILING_DOT_OR_SPACE = /[. ]$/;

const isSafeFileName = (name: string): boolean =>
	!(
		UNSAFE_NAME.test(name) ||
		// Refused, not stripped like attachmentFileName: this checks the wire, and wireFileName never sends one.
		hasHiddenChars(name) ||
		name.startsWith(".") ||
		// Device names Windows reserves, with any extension: `CON`, `nul.txt`, `COM1.tar.gz`.
		isReservedName(name) ||
		TRAILING_DOT_OR_SPACE.test(name)
	);

/**
 * A plain file name from a peer: no folders, no dot files, no hidden characters, nothing Windows
 * refuses or renames. The store chooses where it goes under `attachments/`, so a peer can never pick a path.
 */
export const fileNameSchema = z
	.string()
	.min(1)
	.max(MAX_FILE_NAME)
	.refine(isSafeFileName, "Unsafe file name");

/**
 * The name sync sends for a local asset: core's attachment naming, so it always passes
 * fileNameSchema and an oddly named file still reaches the peer instead of being skipped.
 */
export const wireFileName = (name: string): string =>
	attachmentFileName(name, new Set());

/** What sync sends about an asset; the path and mime type stay local. */
export const syncAssetSchema = assetMetaSchema
	.pick({ hash: true, name: true, size: true })
	.extend({
		name: fileNameSchema,
		size: z.number().int().nonnegative().max(MAX_ASSET_BYTES),
	});
export type SyncAsset = z.infer<typeof syncAssetSchema>;

export const timestampSchema = z.number().int().nonnegative();
