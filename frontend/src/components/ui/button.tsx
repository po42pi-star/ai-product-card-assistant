import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

// shadcn/ui button primitive, styled with the studio's design tokens.
const buttonVariants = cva("button", {
  variants: {
    variant: { primary: "button-primary", outline: "button-outline", ghost: "button-ghost", soft: "button-soft" },
    size: { default: "", small: "button-small", icon: "button-icon" },
  },
  defaultVariants: { variant: "outline", size: "default" },
});

type Props = ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ asChild, type = "button", className, variant, size, ...props }: Props) {
  const Component = asChild ? Slot : "button";
  return <Component type={type} className={twMerge(clsx(buttonVariants({ variant, size }), className))} {...props} />;
}
