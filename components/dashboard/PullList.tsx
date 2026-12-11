import { TriangleAlert } from "lucide-react";
import { Badge, EmptyState } from "@/components/ui";
import type { PickListItem } from "@/lib/needed-items";

function Have({ item }: { item: PickListItem }) {
  return (
    <div className="sk-pull__have">
      {item.short > 0 ? (
        <Badge tone="print" icon={<TriangleAlert className="sk-icon" aria-hidden="true" />}>
          Print {item.short}
        </Badge>
      ) : null}
      <div>{item.have === null ? "Stock unknown" : `${item.have} on shelf`}</div>
    </div>
  );
}

/** What to pull to fill the orders waiting to ship, with short products first. */
export function PullList({ items, unavailable = false }: { items: PickListItem[]; unavailable?: boolean }) {
  return (
    <section>
      <h2 className="sk-section-title">Pull these</h2>
      <p className="sk-section-hint">Short items first, then by quantity.</p>
      {unavailable ? (
        <EmptyState title="Pick list unavailable">The list of items to pull did not load. Reload the page to try again.</EmptyState>
      ) : items.length === 0 ? (
        <EmptyState title="Nothing to pull">No open orders need items right now.</EmptyState>
      ) : (
        <ul className="sk-pull">
          {items.map((item) => (
            <li key={item.sku} className={item.short > 0 ? "sk-pull__row is-short" : "sk-pull__row"}>
              <span className="sk-pull__qty">{item.quantity}</span>
              <div className="sk-pull__name">
                {item.name}
                {item.sku ? <div className="sk-pull__sku">{item.sku}</div> : null}
              </div>
              <Have item={item} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
