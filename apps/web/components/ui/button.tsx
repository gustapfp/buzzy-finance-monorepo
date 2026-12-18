import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

// shadcn/ui Button, shaped by DESING.md §6: pill, 48px, scale(0.96) on press. One `default` per screen.
const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full text-[17px] leading-[25px] font-semibold tracking-[-0.2px] whitespace-nowrap transition-[transform,background-color] duration-100 ease-out active:not-disabled:scale-[0.96] disabled:cursor-progress disabled:opacity-60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground active:bg-primary-pressed",
        secondary: "bg-secondary text-secondary-foreground",
        // Sign in with another provider ("Entrar com Google") on a white card: surface pill, 1.5px line border, ink text.
        outline: "border-[1.5px] border-line bg-surface text-ink",
        // Primary action on a navy screen (landing, login): white pill, navy text.
        inverse: "bg-card text-primary active:bg-accent",
        ghost: "text-muted-foreground hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-12 px-6",
        sm: "h-9 px-4 text-[15px]",
        icon: "size-11 rounded-[12px]",
        inline: "min-h-11 px-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
