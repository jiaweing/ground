"use client";

import { Toaster } from "@ground/ui/components/sonner";

import { ThemeProvider } from "./theme-provider";
import { WindowFrame } from "./window-frame";

export default function Providers({ children }: { children: React.ReactNode }) {
	return (
		<ThemeProvider
			attribute="class"
			defaultTheme="system"
			disableTransitionOnChange
			enableSystem
		>
			{children}
			<Toaster richColors />
			<WindowFrame />
		</ThemeProvider>
	);
}
