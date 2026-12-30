"use client";

import { ProblemPage } from "@/components/problem-page";
import { openReport } from "@/lib/report-dialog";

/** The app failed while it drew the page. The dialogs around it still work. */
export default function AppError({ error }: { error: Error }) {
	return <ProblemPage error={error} onReport={openReport} />;
}
