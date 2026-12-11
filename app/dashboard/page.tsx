"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { PullList } from "@/components/dashboard/PullList";
import { ShipList, type WaitingOrder } from "@/components/dashboard/ShipList";
import { Alert, PageHeader, Skeleton } from "@/components/ui";
import { formatWaiting } from "@/lib/format-waiting";
import { summarizeShortfall, type NeededResponse } from "@/lib/needed-items";
import { isOursToShip, type WaitingScope } from "@/lib/waiting-orders";

interface Order {
  id: string;
  source: string;
  channel: string;
  orderNumber: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  totalPrice: string;
  currency: string;
  orderedAt: string;
  cancelledAt: string | null;
  shipBy: string | null;
}

const EMPTY_NEEDED: NeededResponse = { items: [], orders: [], marketplaceFulfilled: [], stockSyncedAt: null };

const plural = (count: number, word: string) => `${word}${count === 1 ? "" : "s"}`;

/** Says when a needed product's stock count last changed. It is the time of the last change, not of the last sync check. */
function syncedSentence(value: string | null, now: Date = new Date()) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return `Stock last changed today at ${time}.`;
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `Stock last changed ${day}, ${time}.`;
}

export default function Dashboard() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeOrderSources, setActiveOrderSources] = useState<Set<string>>(new Set());
  const [needed, setNeeded] = useState<NeededResponse>(EMPTY_NEEDED);
  const [neededError, setNeededError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [ordersRes, shopifyStatusRes, shipstationStatusRes, syncServiceStatusRes] =
          await Promise.all([
            fetch("/api/orders"),
            fetch("/api/integrations/shopify/connect"),
            fetch("/api/integrations/shipstation/connect"),
            fetch("/api/integrations/sync-service/connect"),
          ]);

        if (!ordersRes.ok) {
          throw new Error("Failed to fetch data");
        }

        const ordersData = await ordersRes.json();

        // Mutual exclusivity means at most one of Shopify and ShipStation is
        // connected; the sync service can run alongside either. An order's
        // `source` that isn't a currently-connected provider is orphaned — nothing will ever sync it again (e.g. a
        // leftover Shopify order after the org switched to ShipStation) —
        // so it's excluded from "waiting" below rather than showing as a
        // false alarm forever.
        const sources = new Set<string>();
        if (shopifyStatusRes.ok) sources.add("shopify");
        if (shipstationStatusRes.ok) sources.add("shipstation");
        if (syncServiceStatusRes.ok) sources.add("sync_service");

        // Same sources as the waiting list, so both cover the same orders. A
        // failure here costs only the pick list; the rest of the page still loads.
        let neededData = EMPTY_NEEDED;
        let neededFailed = false;
        try {
          const neededRes = await fetch(`/api/orders/needed?sources=${[...sources].join(",")}`);
          if (neededRes.ok) neededData = await neededRes.json();
          else neededFailed = true;
        } catch {
          neededFailed = true;
        }

        setOrders(ordersData);
        setActiveOrderSources(sources);
        setNeeded(neededData);
        setNeededError(neededFailed);
      } catch (err) {
        setError(err instanceof Error ? err.message : "An error occurred");
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="sk-today flex flex-col gap-6" aria-busy="true">
        <PageHeader title="Today" subtitle="Loading what needs to ship." />
        <div className="sk-today__cols">
          <Skeleton lines={6} />
          <Skeleton lines={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Alert tone="danger" title="Couldn't load the dashboard.">
        {error}. Reload the page to try again.
      </Alert>
    );
  }

  // Orders with something left to ship (see isAwaitingShipment), oldest first.
  // Intentionally NOT windowed: an old unfulfilled order still needs shipping
  // regardless of age. Excludes orders whose source isn't currently connected
  // (see activeOrderSources above): an orphaned order from a disconnected
  // provider will never update, so it can't be treated as still awaiting action.
  // Orders the marketplace ships itself (FBA) are left out: there is nothing to pull or pack.
  const fillById = new Map(needed.orders.map((fill) => [fill.id, fill]));
  const marketplaceFulfilled = new Set(needed.marketplaceFulfilled ?? []);
  const scope: WaitingScope = { sources: activeOrderSources, marketplaceFulfilled };
  const waiting: WaitingOrder[] = orders
    .filter((o) => isOursToShip(o, scope))
    .sort((a, b) => new Date(a.orderedAt).getTime() - new Date(b.orderedAt).getTime())
    .map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      channel: o.channel,
      orderedAt: o.orderedAt,
      itemCount: fillById.get(o.id)?.itemCount ?? null,
      blocked: fillById.get(o.id)?.blocked ?? false,
      shipBy: o.shipBy,
    }));

  const itemsToShip = needed.items.reduce((sum, item) => sum + item.quantity, 0);
  const { shortItems, unitsToPrint } = summarizeShortfall(needed.items);
  const synced = syncedSentence(needed.stockSyncedAt);

  return (
    <div className="sk-today flex flex-col gap-6">
      <PageHeader
        title={
          <>
            <span className="sk-figure">{waiting.length}</span> {plural(waiting.length, "order")} to ship
            {neededError ? null : (
              <>
                , <span className="sk-figure">{itemsToShip}</span> {plural(itemsToShip, "item")} to pull
              </>
            )}
          </>
        }
        subtitle={
          waiting.length === 0
            ? "Nothing is waiting to ship."
            : `Oldest order has waited ${formatWaiting(waiting[0].orderedAt).toLowerCase()}.${synced ? ` ${synced}` : ""}`
        }
      />

      {shortItems > 0 ? (
        <Alert tone="danger" className="sk-alert--solid" title={`${shortItems} ${plural(shortItems, "item")} short.`}>
          Print {unitsToPrint} to fill open orders.
        </Alert>
      ) : null}

      {neededError ? (
        <Alert tone="danger" title="Couldn't load the pick list.">
          Reload the page to try again.
        </Alert>
      ) : null}

      <div className="sk-today__cols">
        <PullList items={needed.items} unavailable={neededError} />
        <ShipList orders={waiting} />
      </div>
    </div>
  );
}
