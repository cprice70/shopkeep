import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type CheckboxProps = { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

export function Checkbox({ label, className, ...rest }: CheckboxProps) {
  return (
    <label className={cn("sk-check", className)}>
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}
