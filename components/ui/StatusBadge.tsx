import { Ban } from "lucide-react";
import { orderStatusDisplay, type OrderStatusInput } from "@/lib/display-labels";
import { Badge } from "./Badge";

/** Marks an order that holds an item there is not enough stock to fill. */
export function BlockedBadge() {
  return (
    <Badge tone="danger" icon={<Ban className="sk-icon" aria-hidden="true" />}>
      Blocked
    </Badge>
  );
}

/** `synced` is false when the order's source is no longer connected (see orderStatusDisplay). */
export function StatusBadge({
  order,
  blocked = false,
  synced = true,
}: {
  order: OrderStatusInput;
  blocked?: boolean;
  synced?: boolean;
}) {
  if (blocked) return <BlockedBadge />;
  const { label, tone } = orderStatusDisplay(order, synced);
  return <Badge tone={tone}>{label}</Badge>;
}
