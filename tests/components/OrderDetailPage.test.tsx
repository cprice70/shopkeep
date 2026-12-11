import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "o1" }) }));
import OrderDetailPage from "@/app/dashboard/orders/[id]/page";

const detail = {
  id: "o1", source: "sync_service", channel: "shopify", orderNumber: "#1038", financialStatus: "paid", fulfillmentStatus: null,
  totalPrice: "29.00", currency: "USD", orderedAt: "2026-11-18T12:00:00Z", cancelledAt: null,
  lineItems: [{ id: "l1", sku: "CDR-TRI-01", quantity: 2, price: "14.50", title: "Cedar keychain, Tri-Color", productId: "p1", product: { id: "p1", name: "Cedar" } }],
};
function stub(body: unknown, status = 200) {
  global.fetch = vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

/** Answers the order request with `body` and each connection check with its status, 404 (not connected) by default. */
function stubRouted(body: unknown, connections: Record<string, number>) {
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/orders/o1") return new Response(JSON.stringify(body), { status: 200 });
    return new Response("{}", { status: connections[url] ?? 404 });
  }) as unknown as typeof fetch;
}

beforeEach(() => vi.restoreAllMocks());
afterEach(() => cleanup());

describe("Order detail page", () => {
  it("heads the page with the order number, channel label and status badge", async () => {
    stub(detail);
    render(<OrderDetailPage />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toContain("#1038");
    expect(screen.getByText("Shopify").className).toContain("sk-badge--channel");
    expect(screen.getByText("Waiting to ship")).toBeTruthy();
  });
  it("lists line items with SKU and right-aligned numbers, linking to the product", async () => {
    stub(detail);
    render(<OrderDetailPage />);
    const row = (await screen.findByText("Cedar keychain, Tri-Color")).closest("tr") as HTMLElement;
    expect(within(row).getByText("CDR-TRI-01")).toBeTruthy();
    expect(within(row).getByText("2").className).toContain("num");
    expect(within(row).getByRole("link").getAttribute("href")).toBe("/dashboard/products/p1");
  });
  it("offers a way back to the list", async () => {
    stub(detail);
    render(<OrderDetailPage />);
    expect((await screen.findByRole("link", { name: "Back to orders" })).getAttribute("href")).toBe("/dashboard/orders");
  });
  it("does not badge an order from a disconnected source as waiting", async () => {
    stubRouted({ ...detail, source: "shipstation" }, { "/api/integrations/sync-service/connect": 200 });
    render(<OrderDetailPage />);
    expect(await screen.findByText("No longer synced")).toBeTruthy();
    expect(screen.queryByText("Waiting to ship")).toBeNull();
  });
  it("keeps the saved status when a connection check fails", async () => {
    stubRouted({ ...detail, source: "shipstation" }, { "/api/integrations/sync-service/connect": 500 });
    render(<OrderDetailPage />);
    expect(await screen.findByText("Waiting to ship")).toBeTruthy();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith("/api/integrations/sync-service/connect"));
    expect(screen.getByText("Waiting to ship")).toBeTruthy();
    expect(screen.queryByText("No longer synced")).toBeNull();
  });
  it("shows an alert when the order can't be loaded", async () => {
    stub({ error: "Not found" }, 404);
    render(<OrderDetailPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load this order.");
  });
});
