import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OrdersPage from "@/app/dashboard/orders/page";

function order(n: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `o${n}`, source: "sync_service", channel: "amazon", orderNumber: `#${2000 + n}`, financialStatus: "paid", fulfillmentStatus: null,
    totalPrice: "10.00", currency: "USD", orderedAt: "2026-11-18T12:00:00Z", cancelledAt: null, shipBy: null, ...overrides,
  };
}
function stub(orders: unknown[], status = 200) {
  global.fetch = vi.fn(async () => new Response(JSON.stringify(orders), { status })) as unknown as typeof fetch;
}

const CONNECT_URLS: Record<string, string> = {
  shopify: "/api/integrations/shopify/connect",
  shipstation: "/api/integrations/shipstation/connect",
  sync_service: "/api/integrations/sync-service/connect",
};
/** Routes each request to its own answer: the orders, the connection checks and the needed lookup. */
function stubScoped(
  orders: unknown[],
  { disconnected = [], marketplaceFulfilled = [], neededFails = false }: { disconnected?: string[]; marketplaceFulfilled?: string[]; neededFails?: boolean } = {}
) {
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/orders") return new Response(JSON.stringify(orders), { status: 200 });
    if (url.startsWith("/api/orders/needed")) {
      if (neededFails) return new Response("{}", { status: 500 });
      return new Response(JSON.stringify({ items: [], orders: [], marketplaceFulfilled, stockSyncedAt: null }), { status: 200 });
    }
    const source = Object.keys(CONNECT_URLS).find((key) => CONNECT_URLS[key] === url);
    if (!source) return new Response("{}", { status: 404 });
    return new Response("{}", { status: disconnected.includes(source) ? 404 : 200 });
  }) as unknown as typeof fetch;
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => cleanup());

describe("Orders page", () => {
  it("shows mapped status and channel labels", async () => {
    stub([order(1, { channel: "in_person", fulfillmentStatus: "Shipped" })]);
    render(<OrdersPage />);
    const row = (await screen.findByText("#2001")).closest("tr") as HTMLElement;
    expect(within(row).getByText("In person")).toBeTruthy();
    expect(within(row).getByText("Shipped").className).toContain("sk-badge--success");
  });
  it("links each order number to its detail page", async () => {
    stub([order(1)]);
    render(<OrdersPage />);
    expect((await screen.findByRole("link", { name: "#2001" })).getAttribute("href")).toBe("/dashboard/orders/o1");
  });
  it("narrows rows as the search box is typed in", async () => {
    stub([order(1), order(2)]);
    render(<OrdersPage />);
    fireEvent.change(await screen.findByLabelText("Search"), { target: { value: "2002" } });
    expect(screen.queryByText("#2001")).toBeNull();
    expect(screen.getByText("#2002")).toBeTruthy();
  });
  it("offers only channels present in the loaded orders, by label", async () => {
    stub([order(1), order(2, { channel: "in_person" })]);
    render(<OrdersPage />);
    const select = (await screen.findByLabelText("Channel")) as HTMLSelectElement;
    expect([...select.options].map((x) => x.text)).toEqual(["All channels", "Amazon", "In person"]);
  });
  it("shows an empty state with Clear filters when nothing matches", async () => {
    stub([order(1)]);
    render(<OrdersPage />);
    fireEvent.change(await screen.findByLabelText("Search"), { target: { value: "zzz" } });
    expect(screen.getByText("No orders match")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("#2001")).toBeTruthy();
  });
  it("gives the plain empty-state hint while Due by tomorrow is not ticked", async () => {
    stub([order(1)]);
    render(<OrdersPage />);
    fireEvent.change(await screen.findByLabelText("Search"), { target: { value: "zzz" } });
    expect(screen.getByText("Try a different search, status or channel.")).toBeTruthy();
    expect(screen.queryByText(/untick Due by tomorrow/)).toBeNull();
  });
  it("pages 25 at a time and returns to page 1 when a filter changes", async () => {
    stub(Array.from({ length: 30 }, (_, i) => order(i + 1)));
    render(<OrdersPage />);
    expect((await screen.findAllByRole("row")).length).toBe(26);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Showing 26 to 30 of 30")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "Waiting to ship" } });
    expect(screen.getByText(/^Showing 1 to/)).toBeTruthy();
  });
  it("says so when there are no orders at all", async () => {
    stub([]);
    render(<OrdersPage />);
    expect(await screen.findByText("No orders yet")).toBeTruthy();
  });
  it("shows an alert when orders cannot be loaded", async () => {
    stub({ error: "x" } as unknown as unknown[], 500);
    render(<OrdersPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load orders.");
  });
});

describe("Orders page ship-by dates", () => {
  // Local times, so the labels hold in any test machine's time zone.
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString();

  beforeEach(() => {
    // Only Date is faked, so Testing Library's polling timers still run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 1, 10, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
    window.history.pushState({}, "", "/");
  });

  const cell = (orderNumber: string) => {
    const row = screen.getByText(orderNumber).closest("tr") as HTMLElement;
    const index = screen.getAllByRole("columnheader").findIndex((th) => th.textContent === "Ship by");
    return within(row).getAllByRole("cell")[index];
  };

  it("shows a Ship by column with Overdue, Today, Tomorrow and No deadline", async () => {
    stub([
      order(1, { shipBy: at(1, 8) }),
      order(2, { shipBy: at(1, 18) }),
      order(3, { shipBy: at(2, 12) }),
      order(4),
      order(5, { shipBy: at(1, 8), fulfillmentStatus: "Shipped" }),
    ]);
    render(<OrdersPage />);
    await screen.findByText("#2001");
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers.indexOf("Ship by")).toBe(headers.indexOf("Status") + 1);
    expect(headers.indexOf("Total")).toBe(headers.indexOf("Ship by") + 1);
    expect(within(cell("#2001")).getByText("Overdue").className).toContain("text-danger");
    expect(cell("#2002").textContent).toBe("Today");
    expect(cell("#2003").textContent).toBe("Tomorrow");
    expect(within(cell("#2004")).getByText("No deadline").className).toContain("sk-muted");
    expect(cell("#2005").textContent).toBe("");
  });

  it("narrows to due orders when Due by tomorrow is ticked, and Clear filters unticks it", async () => {
    stub([order(1, { shipBy: at(2, 12) }), order(2, { shipBy: at(5, 12) }), order(3)]);
    render(<OrdersPage />);
    const box = (await screen.findByLabelText("Due by tomorrow")) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(screen.getByText("#2001")).toBeTruthy();
    expect(screen.queryByText("#2002")).toBeNull();
    expect(screen.queryByText("#2003")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "zzz" } });
    expect(screen.getByText("Try a different search, status or channel, or untick Due by tomorrow.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect((screen.getByLabelText("Due by tomorrow") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText("#2002")).toBeTruthy();
  });

  it("says how many waiting orders have no deadline while narrowed", async () => {
    stub([
      order(1, { shipBy: at(2, 12) }),
      order(2, { channel: "shopify" }),
      order(3, { channel: "shopify" }),
      order(4, { channel: "tiktok" }),
      order(5, { channel: "tiktok" }),
      order(6, { channel: "amazon", fulfillmentStatus: "Shipped" }),
    ]);
    render(<OrdersPage />);
    fireEvent.click(await screen.findByLabelText("Due by tomorrow"));
    expect(screen.getByText("4 waiting orders have no deadline (Shopify, TikTok Shop)")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Due by tomorrow"));
    expect(screen.queryByText(/have no deadline/)).toBeNull();
  });

  it("starts narrowed when the address ends in ?due=tomorrow", async () => {
    window.history.pushState({}, "", "/dashboard/orders?due=tomorrow");
    stub([order(1, { shipBy: at(2, 12) }), order(2, { channel: "shopify" })]);
    render(<OrdersPage />);
    expect(((await screen.findByLabelText("Due by tomorrow")) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("#2001")).toBeTruthy();
    expect(screen.queryByText("#2002")).toBeNull();
    expect(screen.getByText("1 waiting order has no deadline (Shopify)")).toBeTruthy();
  });

  it("adds ?due=tomorrow while the box is ticked and removes it when unticked or cleared", async () => {
    window.history.pushState({}, "", "/dashboard/orders?foo=bar");
    stub([order(1, { shipBy: at(2, 12) })]);
    render(<OrdersPage />);
    const box = (await screen.findByLabelText("Due by tomorrow")) as HTMLInputElement;
    const address = () => new URLSearchParams(window.location.search);

    fireEvent.click(box);
    expect(address().get("due")).toBe("tomorrow");
    expect(address().get("foo")).toBe("bar");

    fireEvent.click(box);
    expect(address().has("due")).toBe(false);
    expect(address().get("foo")).toBe("bar");

    fireEvent.click(box);
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "zzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(address().has("due")).toBe(false);
    expect(address().get("foo")).toBe("bar");
  });

  it("shows No orders match when nothing is due", async () => {
    stub([order(1, { shipBy: at(5, 12) }), order(2, { channel: "shopify" })]);
    render(<OrdersPage />);
    fireEvent.click(await screen.findByLabelText("Due by tomorrow"));
    expect(screen.getByText("No orders match")).toBeTruthy();
    expect(screen.getByText("1 waiting order has no deadline (Shopify)")).toBeTruthy();
  });
});

describe("Orders page waiting scope", () => {
  // Local times, so the labels hold in any test machine's time zone.
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0).toISOString();

  beforeEach(() => {
    // Only Date is faked, so Testing Library's polling timers still run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 1, 10, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
    window.history.pushState({}, "", "/");
  });

  it("leaves out orders the marketplace fulfils and orders from a disconnected source", async () => {
    stubScoped(
      [
        order(1, { shipBy: at(2, 12) }),
        order(2, { source: "shipstation" }),
        order(3),
        order(4, { channel: "shopify" }),
        order(5, { source: "shipstation", shipBy: at(2, 9) }),
        order(6, { shipBy: at(2, 9) }),
      ],
      { disconnected: ["shipstation"], marketplaceFulfilled: ["o3", "o6"] }
    );
    render(<OrdersPage />);
    fireEvent.click(await screen.findByLabelText("Due by tomorrow"));

    expect(await screen.findByText("1 waiting order has no deadline (Shopify)")).toBeTruthy();
    expect(screen.getByText("#2001")).toBeTruthy();
    for (const orderNumber of ["#2002", "#2003", "#2005", "#2006"]) {
      expect(screen.queryByText(orderNumber)).toBeNull();
    }
  });

  it("does not badge an order from a disconnected source as waiting, or give it a deadline", async () => {
    stubScoped([order(1), order(2, { source: "shipstation", fulfillmentStatus: "pending_fulfillment" })], {
      disconnected: ["shipstation"],
    });
    render(<OrdersPage />);
    const stale = (await screen.findByText("#2002")).closest("tr") as HTMLElement;

    expect((await within(stale).findByText("No longer synced")).className).not.toContain("sk-badge--warning");
    expect(within(stale).queryByText("No deadline")).toBeNull();
    const live = screen.getByText("#2001").closest("tr") as HTMLElement;
    expect(within(live).getByText("Waiting to ship")).toBeTruthy();
    expect(within(live).getByText("No deadline")).toBeTruthy();
  });

  it("still counts and lists them when the waiting scope cannot be loaded", async () => {
    stubScoped(
      [order(1, { source: "shipstation", shipBy: at(2, 9) }), order(2, { source: "shipstation" }), order(3, { channel: "shopify" })],
      { disconnected: ["shipstation"], neededFails: true }
    );
    render(<OrdersPage />);
    fireEvent.click(await screen.findByLabelText("Due by tomorrow"));

    expect(screen.getByText("#2001")).toBeTruthy();
    expect(screen.getByText("2 waiting orders have no deadline (Amazon, Shopify)")).toBeTruthy();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining("/api/orders/needed")));
    expect(screen.getByText("#2001")).toBeTruthy();
    expect(screen.getByText("2 waiting orders have no deadline (Amazon, Shopify)")).toBeTruthy();
  });
});
