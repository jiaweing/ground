import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "@ground/ui/lib/utils";
import type * as React from "react";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
	return (
		<InputPrimitive
			className={cn(
				"h-8 w-full min-w-0 rounded-md bg-foreground/5 px-2.5 py-1 text-base outline-none transition-colors file:inline-flex file:h-6 file:bg-transparent file:font-medium file:text-foreground file:text-sm placeholder:text-muted-foreground focus-visible:bg-foreground/10 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:bg-destructive/10 md:text-sm",
				className
			)}
			data-slot="input"
			type={type}
			{...props}
		/>
	);
}

export { Input };
