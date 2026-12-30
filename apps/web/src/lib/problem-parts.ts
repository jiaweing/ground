import { part } from "@/lib/parts";

/** Errors are rare, so what keeps and shows them comes after the page. */
export const problems = part(() => import("@/lib/problems"));

export const problemScreen = part(() =>
	import("@/components/problem-screen").then((file) => file.ProblemScreen)
);
