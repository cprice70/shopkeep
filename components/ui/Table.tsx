import type { HTMLAttributes, ReactNode, TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Table({ className, ...rest }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="sk-table-wrap">
      <table className={cn("sk-table", className)} {...rest} />
    </div>
  );
}

export function Th({ num, className, ...rest }: { num?: boolean } & ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn(num && "num", className)} {...rest} />;
}

export function Td({ num, className, ...rest }: { num?: boolean } & TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn(num && "num", className)} {...rest} />;
}

/** `short` tints the row to mark a product there is not enough stock for. */
export function Tr({ short, className, ...rest }: { short?: boolean } & HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn(short && "is-short", className)} {...rest} />;
}

/** Second line under a cell's main text, for a SKU or similar. */
export function Sub({ children }: { children: ReactNode }) {
  return <span className="sk-table__sub">{children}</span>;
}
