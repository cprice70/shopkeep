import { isAwaitingShipment } from "@/lib/order-status";

/**
 * The connected order sources, and the orders the marketplace ships itself.
 * Null while it is not known (see fetchWaitingScope).
 */
export interface WaitingScope {
  sources: Set<string>;
  marketplaceFulfilled: Set<string>;
}

export interface WaitingOrderInput {
  id: string;
  source: string;
  cancelledAt: string | null;
  fulfillmentStatus: string | null;
  financialStatus: string | null;
}

/**
 * The one rule for "waiting to ship" on the dashboard and the Orders page:
 * still to ship, from a connected source, and not shipped by the marketplace
 * itself (FBA). With no scope yet only "still to ship" can be told, so an
 * order is never hidden because a lookup has not arrived.
 */
export function isOursToShip(order: WaitingOrderInput, scope: WaitingScope | null): boolean {
  if (!isAwaitingShipment(order)) return false;
  if (scope === null) return true;
  return scope.sources.has(order.source) && !scope.marketplaceFulfilled.has(order.id);
}

/**
 * Whether anything still updates this order: its source is connected. True
 * while the scope is not known, so an order is never marked stale because a
 * lookup has not arrived.
 */
export function isSyncedSource(order: { source: string }, scope: Pick<WaitingScope, "sources"> | null): boolean {
  return scope === null || scope.sources.has(order.source);
}

const CONNECTION_CHECKS = [
  ["shopify", "/api/integrations/shopify/connect"],
  ["shipstation", "/api/integrations/shipstation/connect"],
  ["sync_service", "/api/integrations/sync-service/connect"],
] as const;

/**
 * Which order sources are connected. A 404 from a connection check means not
 * connected; any other failure rejects, so the caller keeps no answer rather
 * than treating a source as gone.
 */
export async function fetchConnectedSources(): Promise<Set<string>> {
  const checks = await Promise.all(CONNECTION_CHECKS.map(([, url]) => fetch(url)));
  const sources = new Set<string>();
  CONNECTION_CHECKS.forEach(([source], index) => {
    const response = checks[index];
    if (response.ok) sources.add(source);
    else if (response.status !== 404) throw new Error(`Connection check failed for ${source}`);
  });
  return sources;
}

/**
 * Loads the scope the dashboard uses: which sources are connected, then which
 * orders among them the marketplace fulfils. Any failure rejects, so the
 * caller keeps no scope rather than hiding orders.
 */
export async function fetchWaitingScope(): Promise<WaitingScope> {
  const sources = await fetchConnectedSources();

  const response = await fetch(`/api/orders/needed?sources=${[...sources].join(",")}`);
  if (!response.ok) throw new Error("Needed lookup failed");
  const data = await response.json();
  return { sources, marketplaceFulfilled: new Set<string>(data.marketplaceFulfilled ?? []) };
}
