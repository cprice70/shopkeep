import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type AlertTone = "danger" | "warning" | "success" | "info";

const ICONS = { danger: TriangleAlert, warning: TriangleAlert, success: CircleCheck, info: Info };

export interface AlertProps {
  tone: AlertTone;
  title?: string;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export function Alert({ tone, title, action, className, children }: AlertProps) {
  const Icon = ICONS[tone];
  return (
    <div className={cn("sk-alert", `sk-alert--${tone}`, className)} role={tone === "danger" ? "alert" : "status"}>
      <Icon className="sk-icon" aria-hidden="true" />
      <div className="sk-alert__text">
        {title ? <span className="sk-alert__title">{title}</span> : null}
        {title && children ? " " : null}
        {children}
      </div>
      {action}
    </div>
  );
}
