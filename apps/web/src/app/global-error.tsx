"use client";

import "../index.css";
import { ProblemPage } from "@/components/problem-page";

/** The last way out: also what surrounds the page failed, so this draws all of it. */
export default function GlobalError({ error }: { error: Error }) {
	return (
		<html lang="en">
			<body className="antialiased">
				<ProblemPage error={error} />
			</body>
		</html>
	);
}
