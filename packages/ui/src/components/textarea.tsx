import { cn } from "@ground/ui/lib/utils";
import type * as React from "react";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
	return (
		<textarea
			className={cn(
				"field-sizing-content flex min-h-16 w-full resize-none rounded-2xl bg-foreground/5 px-3 py-3 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:bg-destructive/10 md:text-sm",
				className
			)}
			data-slot="textarea"
			{...props}
		/>
	);
}

export { Textarea };
