import type { ReactNode } from "react";

export function EmptyState({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="sk-empty">
      <p className="sk-empty__title">{title}</p>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}
