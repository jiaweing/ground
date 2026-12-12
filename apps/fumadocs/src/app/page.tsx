import { redirect } from "next/navigation";

import { docsRoute } from "@/lib/shared";

// Ground has no website yet, so the docs host opens straight on the docs.
export default function HomePage() {
	redirect(docsRoute);
}
