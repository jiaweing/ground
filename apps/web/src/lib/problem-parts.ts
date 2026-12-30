import { part } from "@/lib/parts";

/** Errors are rare, so what keeps them comes after the page. */
export const problems = part(() => import("@/lib/problems"));
