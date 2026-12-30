"use client";

import { ProblemScreen } from "@/components/problem-screen";
import { openReport } from "@/lib/report-dialog";

/** The app failed while it drew the page. The dialogs around it still work. */
export default function AppError({ error }: { error: Error }) {
	return <ProblemScreen error={error} onReport={openReport} />;
}
