import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("sk-card", className)} {...rest} />;
}

export function CardHeader({ title, level = 2, action }: { title: string; level?: 2 | 3; action?: ReactNode }) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className="sk-card__head">
      <Heading className="sk-card__title">{title}</Heading>
      {action}
    </div>
  );
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("sk-card__body", className)} {...rest} />;
}
