import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="sk-pagehead">
      <div>
        <h1 className="sk-pagehead__title">{title}</h1>
        {subtitle ? <p className="sk-pagehead__sub">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}
