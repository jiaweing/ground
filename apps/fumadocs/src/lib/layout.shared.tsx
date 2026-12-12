import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { GroundMark } from "@/components/ground-mark";

import { appName } from "./shared";

export function baseOptions(): BaseLayoutProps {
	return {
		nav: {
			title: (
				<>
					<GroundMark className="size-6 shrink-0" />
					<span className="font-semibold">{appName}</span>
				</>
			),
		},
	};
}
