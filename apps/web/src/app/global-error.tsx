"use client";

import "../index.css";
import { ProblemScreen } from "@/components/problem-screen";
import { currentReport, openIssue } from "@/lib/problems";

/** The last way out: also what surrounds the page failed, so this draws all of it. */
export default function GlobalError({ error }: { error: Error }) {
	return (
		<html lang="en">
			<body className="antialiased">
				<ProblemScreen
					error={error}
					onReport={(id) => openIssue(currentReport(), id)}
				/>
			</body>
		</html>
	);
}
