import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { AppWindowIcon } from "lucide-react";
import { GroundMark } from "@/components/ground-mark";

import { appName, appUrl } from "./shared";

export function baseOptions(): BaseLayoutProps {
	return {
		links: [
			{
				// The app is one of our own sites: same tab, so Back returns here.
				external: false,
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
