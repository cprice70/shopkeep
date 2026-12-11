import { formatShipStationDate } from "@/lib/shipstation-time";

export interface ShipStationOrderItem {
  sku: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface ShipStationOrder {
  orderId: number;
  orderNumber: string;
  orderStatus: string;
  // US Pacific wall time with no offset, e.g. "2026-09-19T16:27:26.5970000";
  // read with parseShipStationDate, never `new Date()`.
  orderDate: string;
  modifyDate: string;
  orderTotal: number;
  items: ShipStationOrderItem[];
  advancedOptions?: {
    storeId?: number;
    source?: string | null;
  };
}

const API_BASE_URL = "https://ssapi.shipstation.com";
const PAGE_SIZE = 500;

/**
 * Orders before this date predate ShipStation becoming a usable order
 * source for backfill purposes — matches Shopify's ORDER_SYNC_START_DATE.
 */
export const ORDER_SYNC_START_DATE = "2026-07-02T00:00:00Z";

function shipStationAuthHeader(apiKey: string, apiSecret: string): string {
  return `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString("base64")}`;
}

/**
 * Fetch every order modified at or after `sinceISODate`, following
 * ShipStation's page-number pagination (unlike Shopify's Link-header
 * cursor, ShipStation's `/orders` response reports `page` and `pages`).
 * ShipStation reads request dates as Pacific wall time, so the instant is
 * converted before it goes on the query string -- a UTC string risks being
 * read as Pacific, starting the window 7-8 hours late.
 */
export async function fetchShipStationOrdersSince(
  apiKey: string,
  apiSecret: string,
  sinceISODate: string
): Promise<ShipStationOrder[]> {
  const orders: ShipStationOrder[] = [];
  let page = 1;
  let totalPages = 1;
  const modifyDateStart = formatShipStationDate(new Date(sinceISODate));

  do {
    const url = `${API_BASE_URL}/orders?modifyDateStart=${encodeURIComponent(modifyDateStart)}&pageSize=${PAGE_SIZE}&page=${page}`;
    const response = await fetch(url, {
      headers: { Authorization: shipStationAuthHeader(apiKey, apiSecret) },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch orders: ${response.status}`);
    }

    const body = await response.json();
    orders.push(...(body.orders || []));
    totalPages = body.pages || 1;
    page += 1;
  } while (page <= totalPages);

  return orders;
}

/**
 * Remove any webhooks this app registered on the account. ShopKeep no longer
 * receives ShipStation webhooks (orders arrive through the scheduled sync), so
 * this only cleans up subscriptions left by earlier versions.
 */
export async function unregisterShipStationWebhook(apiKey: string, apiSecret: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/webhooks`, {
    headers: { Authorization: shipStationAuthHeader(apiKey, apiSecret) },
  });

  if (!response.ok) {
    throw new Error(`Failed to list webhooks: ${response.status}`);
  }

  const body = await response.json();
  const webhooks: Array<{ WebhookID: number; TargetURL: string }> = body.webhooks || [];
  const ourWebhooks = webhooks.filter((webhook) =>
    webhook.TargetURL.endsWith("/api/webhooks/shipstation")
  );

  for (const webhook of ourWebhooks) {
    const response = await fetch(`${API_BASE_URL}/webhooks/${webhook.WebhookID}`, {
      method: "DELETE",
      headers: { Authorization: shipStationAuthHeader(apiKey, apiSecret) },
    });

    if (!response.ok) {
      console.error(`Failed to delete ShipStation webhook ${webhook.WebhookID}: ${response.status}`);
    }
  }
}

/**
 * Validate a set of ShipStation credentials with a lightweight, read-only
 * call, before storing them.
 */
export async function verifyShipStationCredentials(apiKey: string, apiSecret: string): Promise<boolean> {
  const response = await fetch(`${API_BASE_URL}/carriers`, {
    headers: { Authorization: shipStationAuthHeader(apiKey, apiSecret) },
  });
  return response.ok;
}
