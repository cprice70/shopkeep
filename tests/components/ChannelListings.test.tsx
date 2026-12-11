import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import ChannelListings, { type ChannelListing } from "@/components/ChannelListings";

const listing = (channel: string): ChannelListing =>
  ({ id: `l-${channel}`, channel, salePrice: "15.99", qtyOnHand: 1, reorderThreshold: 5, totalSales: 148, status: "active" });
let calls: { url: string; method: string; body?: string }[] = [];
function stub(status = 200) {
  calls = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET", body: init?.body as string | undefined });
    return new Response(JSON.stringify(status === 200 ? {} : { error: "Nope" }), { status });
  }) as unknown as typeof fetch;
}
beforeEach(() => { vi.clearAllMocks(); stub(); });
afterEach(() => cleanup());

describe("ChannelListings", () => {
  it("shows each listing's channel as a label badge", () => {
    render(<ChannelListings productId="p1" channels={[listing("in_person")]} onChange={vi.fn()} />);
    expect(screen.getByText("In person").className).toContain("sk-badge--channel");
  });
  it("offers only channels not yet listed, by label", () => {
    render(<ChannelListings productId="p1" channels={[listing("amazon")]} onChange={vi.fn()} />);
    expect([...(screen.getByLabelText("Channel") as HTMLSelectElement).options].map((o) => o.text))
      .toEqual(["Etsy", "Walmart", "TikTok Shop", "In person"]);
  });
  it("confirms before removing a listing, then removes once and calls onChange", async () => {
    const onChange = vi.fn();
    render(<ChannelListings productId="p1" channels={[listing("amazon")]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByRole("alertdialog", { name: "Remove the Amazon listing?" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
    const confirm = screen.getByRole("button", { name: "Remove listing" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
  });
  it("labels each quantity input for its channel and saves a changed quantity", async () => {
    const onChange = vi.fn();
    render(<ChannelListings productId="p1" channels={[listing("amazon")]} onChange={onChange} />);
    const qty = screen.getByLabelText("Quantity for Amazon");
    fireEvent.change(qty, { target: { value: "7" } });
    fireEvent.blur(qty);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(JSON.parse(calls.find((c) => c.method === "PATCH")?.body ?? "{}")).toEqual({ qtyOnHand: 7 });
  });
  it("asks for a price before adding a listing", () => {
    render(<ChannelListings productId="p1" channels={[]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add listing" }));
    expect(screen.getByText("Enter a price like 14.50.")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
  it("adds a listing with the chosen channel and price", async () => {
    const onChange = vi.fn();
    render(<ChannelListings productId="p1" channels={[]} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Channel"), { target: { value: "walmart" } });
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "14.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Add listing" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(JSON.parse(calls[0].body ?? "{}")).toMatchObject({ channel: "walmart", salePrice: "14.50", qtyOnHand: 0, reorderThreshold: 0 });
  });
  it("says so when the product is listed nowhere", () => {
    render(<ChannelListings productId="p1" channels={[]} onChange={vi.fn()} />);
    expect(screen.getByText("Not listed anywhere yet")).toBeTruthy();
  });
});

describe("ChannelListings input checks", () => {
  it.each(["$14.50", "abc", "14,50"])("rejects the price %s before sending anything", (price) => {
    render(<ChannelListings productId="p1" channels={[]} onChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: price } });
    fireEvent.click(screen.getByRole("button", { name: "Add listing" }));
    expect(screen.getByText("Enter a price like 14.50.")).toBeTruthy();
    expect(screen.getByLabelText("Price").getAttribute("aria-invalid")).toBe("true");
    expect(calls).toHaveLength(0);
  });
  it("rejects a reorder point that is not a whole number", () => {
    render(<ChannelListings productId="p1" channels={[]} onChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "14.50" } });
    fireEvent.change(screen.getByLabelText("Reorder at"), { target: { value: "2.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Add listing" }));
    expect(screen.getByText("Enter a whole number, zero or more.")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});

describe("ChannelListings failures", () => {
  it("closes the dialog and toasts when removing fails on the server", async () => {
    stub(500);
    render(<ChannelListings productId="p1" channels={[listing("amazon")]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove listing" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't remove the listing. Try again."));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("closes the dialog and toasts when the network fails", async () => {
    global.fetch = vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    render(<ChannelListings productId="p1" channels={[listing("amazon")]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove listing" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't remove the listing. Try again."));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("toasts after a listing is removed", async () => {
    render(<ChannelListings productId="p1" channels={[listing("amazon")]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove listing" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Amazon listing removed"));
  });
});
