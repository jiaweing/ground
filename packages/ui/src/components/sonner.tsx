"use client";

import {
	CircleCheckIcon,
	InfoIcon,
	Loader2Icon,
	OctagonXIcon,
	TriangleAlertIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";

const Toaster = ({ ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();

	return (
		<Sonner
			className="toaster group"
			icons={{
				error: <OctagonXIcon className="size-4" />,
				info: <InfoIcon className="size-4" />,
				loading: <Loader2Icon className="size-4 animate-spin" />,
				success: <CircleCheckIcon className="size-4" />,
				warning: <TriangleAlertIcon className="size-4" />,
			}}
			style={
				{
					"--border-radius": "var(--radius-3xl)",
					"--normal-bg": "var(--popover)",
					"--normal-border": "transparent",
					"--normal-text": "var(--popover-foreground)",
				} as React.CSSProperties
			}
			theme={theme as ToasterProps["theme"]}
			toastOptions={{
				classNames: {
					actionButton:
						"h-7! rounded-full! px-3! pointer-coarse:h-10! pointer-coarse:px-4!",
					cancelButton:
						"h-7! rounded-full! px-3! pointer-coarse:h-10! pointer-coarse:px-4!",
					toast: "cn-toast px-5! font-sans",
				},
			}}
			{...props}
		/>
	);
};

export { Toaster };
