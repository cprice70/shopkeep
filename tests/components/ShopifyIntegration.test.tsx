import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import ShopifyIntegration from "@/components/ShopifyIntegration";

const connected = { shopDomain: "your-store.myshopify.com", lastSyncedAt: "2026-11-20T09:14:00Z", ordersScopeGranted: true, ordersBackfilledAt: "2026-07-26", reauthorizationRequired: false };
let calls: { url: string; method: string }[] = [];
function stub(connection: unknown | null, disconnectStatus = 200) {
  calls = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); calls.push({ url, method: init?.method ?? "GET" });
    if (url.endsWith("/disconnect")) return new Response(JSON.stringify(disconnectStatus === 200 ? {} : { error: "Nope" }), { status: disconnectStatus });
    return connection ? new Response(JSON.stringify(connection)) : new Response(JSON.stringify({}), { status: 404 });
  }) as unknown as typeof fetch;
}
const disconnects = () => calls.filter((c) => c.url.endsWith("/disconnect")).length;
beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("ShopifyIntegration", () => {
  it("shows Connected as a success badge when a store is linked", async () => {
    stub(connected); render(<ShopifyIntegration />);
    expect((await screen.findByText("Connected")).className).toContain("sk-badge--success");
    expect(screen.getByText("your-store.myshopify.com")).toBeTruthy();
  });
  it("shows Not connected and the connect form when no store is linked", async () => {
    stub(null); render(<ShopifyIntegration />);
    expect((await screen.findByText("Not connected")).className).toContain("sk-badge");
    expect(screen.getByLabelText("Store domain")).toBeTruthy();
  });
  it("confirms before disconnecting and says what stays", async () => {
    stub(connected); render(<ShopifyIntegration />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    const dialog = screen.getByRole("alertdialog", { name: "Disconnect this Shopify store?" });
    expect(dialog.textContent).toContain("Already-synced products will stay, but won't update anymore.");
    expect(disconnects()).toBe(0);
  });
  it("disconnects once after confirming and toasts", async () => {
    stub(connected); render(<ShopifyIntegration />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    const confirm = screen.getByRole("button", { name: "Disconnect store" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Shopify store disconnected"));
    expect(disconnects()).toBe(1);
  });
  it("keeps the connection when the dialog is cancelled", async () => {
    stub(connected); render(<ShopifyIntegration />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep connected" }));
    expect(disconnects()).toBe(0);
    expect(screen.getByText("your-store.myshopify.com")).toBeTruthy();
  });
});

describe("ShopifyIntegration blocked by ShipStation", () => {
  function stubBlocked() {
    calls = [];
    let blocked = true;
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input); calls.push({ url, method: init?.method ?? "GET" });
      if (url === "/api/integrations/shipstation/disconnect") { blocked = false; return new Response("{}"); }
      return new Response(JSON.stringify({ blockedByOtherProvider: blocked }), { status: 404 });
    }) as unknown as typeof fetch;
  }
  it("offers to disconnect ShipStation, asks first, then shows the connect form", async () => {
    stubBlocked(); render(<ShopifyIntegration />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect ShipStation" }));
    expect(screen.getByRole("alertdialog", { name: "Disconnect ShipStation?" })).toBeTruthy();
    expect(calls.some((c) => c.url.includes("shipstation/disconnect"))).toBe(false);
    fireEvent.click(screen.getAllByRole("button", { name: "Disconnect ShipStation" }).at(-1) as HTMLElement);
    expect(await screen.findByLabelText("Store domain")).toBeTruthy();
    expect(toast.success).toHaveBeenCalledWith("ShipStation disconnected");
  });
});
