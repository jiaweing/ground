import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { AppWindowIcon } from "lucide-react";
import { GroundMark } from "@/components/ground-mark";

import { appName, appUrl } from "./shared";

export function baseOptions(): BaseLayoutProps {
	return {
		links: [
			{
				external: true,
				icon: <AppWindowIcon />,
				text: "Open the app",
				url: appUrl,
			},
		],
		nav: {
			title: (
				<>
					<GroundMark className="size-6 shrink-0" />
					<span className="font-medium">{appName}</span>
				</>
			),
		},
	};
}
