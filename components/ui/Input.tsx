import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type InputProps = {
  invalid?: boolean;
  /** Narrow, right-aligned numeric field for quantities. */
  qty?: boolean;
  /** Monospace text, for SKUs and prices. */
  mono?: boolean;
} & InputHTMLAttributes<HTMLInputElement>;

export function Input({ invalid, qty, mono, className, ...rest }: InputProps) {
  return (
    <input
      className={cn("sk-input", qty && "sk-input--qty", mono && "sk-mono", className)}
      aria-invalid={invalid ? true : undefined}
      inputMode={qty ? "numeric" : undefined}
      {...rest}
    />
  );
}

export function Textarea({ invalid, className, style, ...rest }: { invalid?: boolean } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn("sk-input", className)}
      style={{ height: "auto", padding: "8px 12px", resize: "vertical", ...style }}
      aria-invalid={invalid ? true : undefined}
      {...rest}
    />
  );
}
