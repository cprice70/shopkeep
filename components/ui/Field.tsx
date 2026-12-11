import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface FieldProps {
  label: string;
  /** id of the control inside. The hint gets `${htmlFor}-hint`, the error `${htmlFor}-error`. */
  htmlFor: string;
  hint?: string;
  /** Replaces the hint when set. */
  error?: string;
  className?: string;
  children: ReactNode;
}

export function Field({ label, htmlFor, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn("sk-field", className)}>
      <label className="sk-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <span className="sk-error" id={`${htmlFor}-error`}>
          {error}
        </span>
      ) : hint ? (
        <span className="sk-hint" id={`${htmlFor}-hint`}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}
