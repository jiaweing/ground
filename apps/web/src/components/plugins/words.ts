import type { PluginRow } from "@/lib/plugins/state";

/** What went wrong, for the user. */
export const words = (cause: unknown): string =>
	cause instanceof Error ? cause.message : String(cause);

export const nameOf = ({ id, manifest }: PluginRow): string =>
	manifest?.name ?? id;
