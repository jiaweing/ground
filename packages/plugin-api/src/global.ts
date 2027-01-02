import type { Ground } from "./api";

/** `ground` for the type checker, in a plugin's own code. */
declare global {
	const ground: Ground;
}
