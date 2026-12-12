import { z } from "zod";
import {
	MANIFEST_BATCH,
	PAIRING_NONCE_BYTES,
	PAIRING_PROOF_BYTES,
} from "./constants";
import {
	deviceNameSchema,
	docIdSchema,
	endpointIdSchema,
	syncAssetSchema,
	ticketSchema,
	timestampSchema,
} from "./schemas";

const STATE_VECTOR_MAX_BYTES = 64 * 1024;
const DIGEST_MAX_BYTES = 64;

const bytes = (min: number, max: number) =>
	z
		.custom<Uint8Array>((value) => value instanceof Uint8Array, "Not bytes")
		.refine((b) => b.length >= min && b.length <= max, "Wrong byte length");
const exactBytes = (length: number) => bytes(length, length);
const assetOffsetSchema = syncAssetSchema.shape.size;
const batch = <T extends z.ZodType>(item: T) =>
	z.array(item).max(MANIFEST_BATCH);

export const tombstoneSchema = z.object({
	deletedAt: timestampSchema,
	docId: docIdSchema,
});
export type Tombstone = z.infer<typeof tombstoneSchema>;

const docEntrySchema = z.object({
	deleteSetDigest: bytes(0, DIGEST_MAX_BYTES),
	docId: docIdSchema,
	stateVector: bytes(0, STATE_VECTOR_MAX_BYTES),
});
export type DocEntry = z.infer<typeof docEntrySchema>;

/** Why a pairing was refused; each side shows its own text, never the peer's. */
export const pairRejectReasons = [
	"wrong-code",
	"busy",
	"cancelled",
	"expired",
	"protocol",
] as const;
export type PairRejectReason = (typeof pairRejectReasons)[number];

/**
 * Every message on the wire. Frames are decoded, then parsed with this schema before any code
 * reads them, so a peer can only ever hand the session a well-formed message.
 */
export const messageSchema = z.discriminatedUnion("type", [
	z.object({
		deviceName: deviceNameSchema,
		type: z.literal("hello"),
		version: z.number().int().nonnegative(),
	}),
	z.object({ entries: batch(tombstoneSchema), type: z.literal("tombstones") }),
	z.object({
		done: z.boolean(),
		entries: batch(docEntrySchema),
		type: z.literal("docs"),
	}),
	z.object({
		done: z.boolean(),
		entries: batch(syncAssetSchema),
		type: z.literal("assets"),
	}),
	z.object({
		docId: docIdSchema,
		type: z.literal("update"),
		update: bytes(1, Number.MAX_SAFE_INTEGER),
	}),
	z.object({ docId: docIdSchema, type: z.literal("want-full") }),
	z.object({
		docId: docIdSchema,
		type: z.literal("full"),
		update: bytes(1, Number.MAX_SAFE_INTEGER),
	}),
	z.object({
		deletedAt: timestampSchema,
		docId: docIdSchema,
		type: z.literal("delete"),
	}),
	z.object({ asset: syncAssetSchema, type: z.literal("asset-have") }),
	/** The offset is the bytes already received by an earlier, interrupted transfer. */
	z.object({
		hash: syncAssetSchema.shape.hash,
		offset: assetOffsetSchema,
		type: z.literal("asset-want"),
	}),
	/** Followed on its stream by the asset's bytes from `offset` to the end. */
	z.object({
		asset: syncAssetSchema,
		offset: assetOffsetSchema,
		type: z.literal("asset-data"),
	}),
	z.object({ type: z.literal("ping") }),
	z.object({ type: z.literal("unpair") }),
	z.object({
		commit: exactBytes(PAIRING_PROOF_BYTES),
		type: z.literal("pair-commit"),
	}),
	z.object({
		nonce: exactBytes(PAIRING_NONCE_BYTES),
		type: z.literal("pair-challenge"),
	}),
	z.object({
		deviceName: deviceNameSchema,
		nonce: exactBytes(PAIRING_NONCE_BYTES),
		proof: exactBytes(PAIRING_PROOF_BYTES),
		ticket: ticketSchema,
		type: z.literal("pair-request"),
	}),
	z.object({
		deviceId: endpointIdSchema,
		deviceName: deviceNameSchema,
		proof: exactBytes(PAIRING_PROOF_BYTES),
		ticket: ticketSchema,
		type: z.literal("pair-accept"),
	}),
	z.object({ type: z.literal("pair-confirm") }),
	z.object({
		reason: z.enum(pairRejectReasons),
		type: z.literal("pair-reject"),
	}),
]);

export type Message = z.infer<typeof messageSchema>;
export type MessageType = Message["type"];
export type MessageOf<T extends MessageType> = Extract<Message, { type: T }>;
