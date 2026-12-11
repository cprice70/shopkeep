import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import Dashboard from "@/app/dashboard/page";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function order(overrides: Record<string, unknown>) {
  return {
    id: String(overrides.orderNumber),
    source: "sync_service",
    channel: "amazon",
    financialStatus: "paid",
    fulfillmentStatus: "Unshipped",
    totalPrice: "10.00",
    currency: "USD",
    orderedAt: new Date().toISOString(),
    cancelledAt: null,
    shipBy: null,
    ...overrides,
  };
}

const EMPTY_NEEDED = { items: [], orders: [], marketplaceFulfilled: [], stockSyncedAt: null };

function stubFetch(
  orders: unknown[],
  connected: { shipstation: boolean; syncService: boolean },
  needed: { items?: unknown[]; orders?: unknown[]; marketplaceFulfilled?: string[]; stockSyncedAt?: string | null } | "fail" = {}
) {
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/orders") return jsonResponse(orders);
    if (url.startsWith("/api/orders/needed")) {
      return needed === "fail" ? jsonResponse({ error: "boom" }, 500) : jsonResponse({ ...EMPTY_NEEDED, ...needed });
    }
    if (url === "/api/integrations/shipstation/connect") {
      return connected.shipstation ? jsonResponse({}) : jsonResponse({ error: "none" }, 404);
    }
    if (url === "/api/integrations/sync-service/connect") {
      return connected.syncService ? jsonResponse({ connected: true }) : jsonResponse({ error: "none" }, 404);
    }
    return jsonResponse({ error: "none" }, 404);
  }) as unknown as typeof fetch;
}

const SYNC = { shipstation: false, syncService: true };
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

async function listOf(name: string) {
  render(<Dashboard />);
  const heading = await screen.findByRole("heading", { name });
  return within(heading.closest("section") as HTMLElement);
}
const shipList = () => listOf("Ship these");
const pullList = () => listOf("Pull these");

const short = { sku: "CDR-TRI-01", name: "Cedar keychain, Tri-Color", quantity: 4, left: -3, have: 1, short: 3 };
const short2 = { sku: "HPS-BLK", name: "Headphone stand, black", quantity: 3, left: -2, have: 1, short: 2 };
const ok = { sku: "PLT-S-SAGE", name: "Planter, small, sage", quantity: 9, left: 13, have: 22, short: 0 };
const unknown = { sku: "DRG-ART-TEAL", name: "Articulated dragon, teal", quantity: 3, left: null, have: null, short: 0 };

beforeEach(() => vi.restoreAllMocks());
afterEach(() => cleanup());

describe("Dashboard ship list", () => {
  it("lists unshipped sync service orders and leaves out shipped ones", async () => {
    stubFetch(
      [
        order({ orderNumber: "AMZ-UNSHIPPED" }),
        order({ orderNumber: "AMZ-SHIPPED", fulfillmentStatus: "Shipped" }),
        order({ orderNumber: "ETSY-DONE", channel: "etsy", fulfillmentStatus: "Completed" }),
      ],
      SYNC
    );

    const list = await shipList();

    expect(list.getByText("AMZ-UNSHIPPED")).toBeTruthy();
    expect(list.queryByText("AMZ-SHIPPED")).toBeNull();
    expect(list.queryByText("ETSY-DONE")).toBeNull();
  });

  it("leaves out orders from a ShipStation connection that was removed", async () => {
    stubFetch([order({ orderNumber: "SS-ORPHAN", source: "shipstation", fulfillmentStatus: null })], SYNC);

    const list = await shipList();

    expect(list.queryByText("SS-ORPHAN")).toBeNull();
    expect(list.getByText("Nothing waiting to ship")).toBeTruthy();
  });

  it("marks blocked orders in words and links to the order", async () => {
    stubFetch(
      [order({ orderNumber: "o-new", orderedAt: hoursAgo(2) }), order({ orderNumber: "o-old", orderedAt: hoursAgo(50) })],
      SYNC,
      { orders: [{ id: "o-old", itemCount: 4, blocked: true }, { id: "o-new", itemCount: 1, blocked: false }] }
    );

    const list = await shipList();
    const old = list.getByText("o-old").closest("li") as HTMLElement;
    const fresh = list.getByText("o-new").closest("li") as HTMLElement;

    expect(within(old).getByText("Waiting on a print")).toBeTruthy();
    expect(old.textContent).toContain("4 items");
    expect(within(old).getByRole("link", { name: "o-old" }).getAttribute("href")).toBe("/dashboard/orders/o-old");
    expect(within(fresh).queryByText("Waiting on a print")).toBeNull();
  });

  it("shows channel labels, never raw values", async () => {
    stubFetch([order({ orderNumber: "POP-1", channel: "in_person" })], SYNC);

    const list = await shipList();

    expect(list.getByText(/In person/)).toBeTruthy();
    expect(list.queryByText(/in_person/)).toBeNull();
  });
});

describe("Dashboard pull list", () => {
  it("lists each variant with the quantity needed", async () => {
    stubFetch([], SYNC, {
      items: [
        { sku: "PUG-1", name: "Pug Eyeglass Holder", quantity: 5, left: 2, have: 7, short: 0 },
        { sku: "CEDAR-RW", name: "Cedar Eyeglass Holder — Red & White", quantity: 1, left: 0, have: 1, short: 0 },
      ],
    });

    const list = await pullList();

    const pug = list.getByText("Pug Eyeglass Holder").closest("li") as HTMLElement;
    expect(within(pug).getByText("PUG-1")).toBeTruthy();
    expect(within(pug).getByText("5")).toBeTruthy();
    expect(within(pug).getByText("7 on shelf")).toBeTruthy();
    expect(list.getByText("Cedar Eyeglass Holder — Red & White")).toBeTruthy();
  });

  it("asks for the connected order sources only", async () => {
    stubFetch([], SYNC);

    await pullList();

    expect(global.fetch).toHaveBeenCalledWith("/api/orders/needed?sources=sync_service");
  });

  it("says there is nothing to pull when no orders are pending", async () => {
    stubFetch([], SYNC);

    const list = await pullList();

    expect(list.getByText("Nothing to pull")).toBeTruthy();
  });

  it("shows Print N on a short row, first in the list", async () => {
    stubFetch([], SYNC, { items: [short, ok] });

    const list = await pullList();
    const rows = list.getAllByRole("listitem");

    expect(rows[0].textContent).toContain("Cedar keychain, Tri-Color");
    expect(rows[0].className).toContain("is-short");
    expect(within(rows[0]).getByText("Print 3")).toBeTruthy();
    expect(within(rows[0]).getByText("CDR-TRI-01")).toBeTruthy();
    expect(rows[1].className).not.toContain("is-short");
  });

  it("says Stock unknown when stock is not known, and N on shelf when covered", async () => {
    stubFetch([], SYNC, { items: [ok, unknown] });

    const list = await pullList();

    const dragon = list.getByText("Articulated dragon, teal").closest("li") as HTMLElement;
    expect(within(dragon).getByText("Stock unknown")).toBeTruthy();
    expect(within(list.getByText("Planter, small, sage").closest("li") as HTMLElement).getByText("22 on shelf")).toBeTruthy();
  });
});

describe("Dashboard headline and shortfall alert", () => {
  it("headlines the orders to ship and items to pull", async () => {
    stubFetch([order({ orderNumber: "o1" }), order({ orderNumber: "o2" })], SYNC, {
      items: [short, { ...ok, quantity: 1 }],
    });
    render(<Dashboard />);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("2 orders to ship, 5 items to pull");
  });

  it("uses the singular for one order and one item", async () => {
    stubFetch([order({ orderNumber: "o1" })], SYNC, { items: [{ ...ok, quantity: 1 }] });
    render(<Dashboard />);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("1 order to ship, 1 item to pull");
  });

  it("raises a shortfall alert that says how many to print", async () => {
    stubFetch([], SYNC, { items: [short, short2, ok] });
    render(<Dashboard />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("2 items short.");
    expect(alert.textContent).toContain("Print 5 to fill open orders.");
    expect(alert.className).toContain("sk-alert--solid");
  });

  it("says 1 item short for a single short product", async () => {
    stubFetch([], SYNC, { items: [short, ok] });
    render(<Dashboard />);

    expect((await screen.findByRole("alert")).textContent).toContain("1 item short.");
  });

  it("shows no alert when nothing is short", async () => {
    stubFetch([], SYNC, { items: [ok, unknown] });
    render(<Dashboard />);

    await screen.findByRole("heading", { name: "Pull these" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows only the pull and ship lists", async () => {
    stubFetch([], SYNC);
    render(<Dashboard />);

    await screen.findByRole("heading", { name: "Pull these" });
    expect(screen.getByRole("heading", { name: "Ship these" })).toBeTruthy();
    expect(screen.queryByText(/Revenue|Low stock|Recent products|Last 7 days|Last 30 days/i)).toBeNull();
    expect(global.fetch).not.toHaveBeenCalledWith("/api/parts");
    expect(global.fetch).not.toHaveBeenCalledWith("/api/products");
  });

  it("still renders the ship list with an error alert when the needed request fails", async () => {
    stubFetch([order({ orderNumber: "o1" }), order({ orderNumber: "o2" })], SYNC, "fail");
    render(<Dashboard />);

    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load the pick list.");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("2 orders to ship");
    expect(screen.getByText("Pick list unavailable")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ship these" })).toBeTruthy();
    expect(screen.getByText("o1")).toBeTruthy();
    expect(screen.getByText("o2")).toBeTruthy();
  });

  it("works with no order source connected", async () => {
    stubFetch([order({ orderNumber: "o1" })], { shipstation: false, syncService: false });
    render(<Dashboard />);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("0 orders to ship, 0 items to pull");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Dashboard review fixes", () => {
  it("does not claim there is nothing to pull, or count items, when the pick list failed to load", async () => {
    stubFetch([order({ orderNumber: "o1" })], SYNC, "fail");
    render(<Dashboard />);

    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("1 order to ship");
    expect(screen.queryByText("Nothing to pull")).toBeNull();
    expect(screen.getByText("Pick list unavailable")).toBeTruthy();
  });

  it("gives the date when stock last changed on an earlier day", async () => {
    const old = new Date(Date.now() - 3 * 24 * 3_600_000);
    stubFetch([order({ orderNumber: "o1" })], SYNC, { items: [ok], stockSyncedAt: old.toISOString() });
    render(<Dashboard />);

    await screen.findByRole("heading", { level: 1 });
    const day = old.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    expect(screen.getByText(new RegExp(`Stock last changed ${day},`))).toBeTruthy();
  });

  it("says today with the time when stock changed today", async () => {
    stubFetch([order({ orderNumber: "o1" })], SYNC, { items: [ok], stockSyncedAt: new Date().toISOString() });
    render(<Dashboard />);

    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText(/Stock last changed today at \d/)).toBeTruthy();
  });
});

describe("Dashboard marketplace-fulfilled orders", () => {
  it("leaves orders the marketplace ships itself out of the ship list and the headline", async () => {
    stubFetch([order({ orderNumber: "MFN-1" }), order({ orderNumber: "FBA-1" })], SYNC, {
      orders: [{ id: "MFN-1", itemCount: 1, blocked: false }],
      marketplaceFulfilled: ["FBA-1"],
    });

    const list = await shipList();

    expect(list.getByText("MFN-1")).toBeTruthy();
    expect(list.queryByText("FBA-1")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("1 order to ship");
  });

  it("does not count an order from a disconnected source or one the marketplace ships", async () => {
    stubFetch(
      [
        order({ orderNumber: "DUE" }),
        order({ orderNumber: "SS-ORPHAN", source: "shipstation", fulfillmentStatus: null }),
        order({ orderNumber: "FBA-1" }),
      ],
      SYNC,
      { marketplaceFulfilled: ["FBA-1"] }
    );

    const list = await shipList();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("1 order to ship");
    expect(list.getByText("DUE")).toBeTruthy();
    expect(list.queryByText("SS-ORPHAN")).toBeNull();
    expect(list.queryByText("FBA-1")).toBeNull();
  });
});
