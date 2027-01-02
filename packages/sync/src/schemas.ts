import { attachmentFileName, isReservedName } from "@ground/core/files/names";
import { isIgnoredPath } from "@ground/core/files/paths";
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
 * refuses or renames.
 */
export const fileNameSchema = z
	.string()
	.min(1)
	.max(MAX_FILE_NAME)
	.refine(isSafeFileName, "Unsafe file name");

const isPlainName = (name: string): boolean =>
	fileNameSchema.safeParse(name).success;

/** The longest file name on Linux and macOS, in bytes. */
const MAX_FILE_NAME_BYTES = 255;

/**
 * The name sync sends for a local asset: its own where every system takes it, so links to it keep
 * working, otherwise core's attachment naming. It always passes fileNameSchema, and an oddly
 * named file still reaches the peer instead of being skipped.
 */
export const wireFileName = (name: string): string =>
	isPlainName(name) && Buffer.byteLength(name) <= MAX_FILE_NAME_BYTES
		? name
		: attachmentFileName(name, new Set());

const MAX_FOLDER = 1024;

/**
 * The folder of a file from a peer, inside the workspace: empty for its top, otherwise names that
 * each pass fileNameSchema. So never `..`, a drive, `.trash`, `.ground` or another hidden folder.
 */
export const assetFolderSchema = z
	.string()
	.max(MAX_FOLDER)
	.refine(
		(folder) =>
			folder === "" ||
			(!isIgnoredPath(folder) && folder.split("/").every(isPlainName)),
		"Unsafe folder"
	);

/** What sync sends about an asset; the mime type stays local. */
export const syncAssetSchema = assetMetaSchema
	.pick({ hash: true, name: true, size: true })
	.extend({
		/** Left out for `attachments/`, where files added in Ground go. */
		folder: assetFolderSchema.optional(),
		name: fileNameSchema,
		size: z.number().int().nonnegative().max(MAX_ASSET_BYTES),
	});
export type SyncAsset = z.infer<typeof syncAssetSchema>;

export const timestampSchema = z.number().int().nonnegative();
