import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import Image from "next/image";

import { appName } from "./shared";

export function baseOptions(): BaseLayoutProps {
	return {
		nav: {
			title: (
				<>
					<Image
						alt=""
						height={24}
						priority
						src="/ground-icon.png"
						width={24}
					/>
					<span className="font-semibold">{appName}</span>
				</>
			),
		},
	};
}
