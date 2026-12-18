import * as React from "react";

import { cn } from "@/lib/utils";

// shadcn/ui Input, DESING.md §6 TextField: 48px, radius 12, 1.5px border, navy on focus, expense on error.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-12 w-full min-w-0 rounded-[12px] border-[1.5px] border-input bg-card px-4 text-[17px] text-foreground transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:border-primary focus-visible:shadow-[0_0_0_1px_var(--color-primary)]",
        "aria-invalid:border-destructive aria-invalid:focus-visible:shadow-[0_0_0_1px_var(--color-destructive)]",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
