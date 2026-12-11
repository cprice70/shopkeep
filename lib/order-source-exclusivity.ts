import { db } from "@/lib/db";
import { shopifyConnections, shipstationConnections } from "@/drizzle/schema";
import { eq } from "drizzle-orm";

export type OrderSourceProvider = "shopify" | "shipstation";

/**
 * Look up the OTHER order-source provider's connection row for an
 * organization — the shared check behind the mutual-exclusivity guarantee
 * (an org can only have one of Shopify or ShipStation connected at a
 * time). A non-null result means `thisProvider` must not be allowed to
 * connect. Used both to enforce the guarantee (reject a connect attempt)
 * and to report it for display (`blockedByOtherProvider` in a status
 * response).
 */
export async function getOtherProviderConnection(organizationId: string, thisProvider: OrderSourceProvider) {
  if (thisProvider === "shopify") {
    return db.query.shipstationConnections.findFirst({
      where: eq(shipstationConnections.organizationId, organizationId),
    });
  }

  return db.query.shopifyConnections.findFirst({
    where: eq(shopifyConnections.organizationId, organizationId),
  });
}
