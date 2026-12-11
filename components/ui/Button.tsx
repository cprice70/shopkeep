import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "md" | "sm";

export type ButtonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** When set, renders a link styled as a button. */
  href?: string;
  ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>;

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn("sk-btn", `sk-btn--${variant}`, size === "sm" && "sk-btn--sm", className);
}

export function Button({ variant = "primary", size = "md", href, className, children, ...rest }: ButtonProps) {
  const classes = buttonClass(variant, size, className);
  if (href !== undefined) {
    // Button-only attributes have no meaning on a link.
    const anchorRest: Record<string, unknown> = { ...rest };
    delete anchorRest.type;
    delete anchorRest.disabled;
    delete anchorRest.ref;
    return (
      <Link href={href} className={classes} {...(anchorRest as AnchorHTMLAttributes<HTMLAnchorElement>)}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className={classes} {...rest}>
      {children}
    </button>
  );
}
