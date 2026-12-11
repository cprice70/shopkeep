import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import InventoryPage from "@/app/dashboard/inventory/page";

const part = (id: string, name: string, sku: string, qtyOnHand: number, reorderThreshold: number, location: string | null = null) =>
  ({ id, name, sku, qtyOnHand, reorderThreshold, location, cost: "0.08", unit: "unit" });
const parts = [
  part("a", "PLA filament, tan, 1 kg", "FIL-PLA-TAN", 6, 3, "Shelf B2"),
  part("b", "Keyring, 25 mm", "KR-25", 0, 50),
  part("c", "PLA filament, black, 1 kg", "FIL-PLA-BLK", 2, 3, "Shelf B2"),
];
let calls: { url: string; method: string }[] = [];
function stub(opts: { deleteStatus?: number; list?: unknown[] } = {}) {
  calls = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET" });
    if (init?.method === "DELETE") return new Response("{}", { status: opts.deleteStatus ?? 200 });
    return new Response(JSON.stringify(opts.list ?? parts));
  }) as unknown as typeof fetch;
}
const rowOf = async (name: string) => (await screen.findByText(name)).closest("tr") as HTMLElement;
beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("Inventory page", () => {
  it("shows the quantity on hand, reorder point and a labelled stock badge", async () => {
    stub(); render(<InventoryPage />);
    const row = await rowOf("Keyring, 25 mm");
    expect(within(row).getByText("Out of stock").className).toContain("sk-badge--danger");
    expect(within(row).getByText("KR-25")).toBeTruthy();
    expect(within(row).getByText("50")).toBeTruthy();
    expect(within(await rowOf("PLA filament, tan, 1 kg")).getByText("6")).toBeTruthy();
  });
  it("lists out of stock first, then low, then the rest", async () => {
    stub(); render(<InventoryPage />);
    await rowOf("Keyring, 25 mm");
    const names = screen.getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.firstChild?.textContent);
    expect(names).toEqual(["Keyring, 25 mm", "PLA filament, black, 1 kg", "PLA filament, tan, 1 kg"]);
  });
  it("filters by search over name and SKU", async () => {
    stub(); render(<InventoryPage />);
    fireEvent.change(await screen.findByLabelText("Search"), { target: { value: "fil-pla" } });
    expect(screen.queryByText("Keyring, 25 mm")).toBeNull();
    expect(screen.getByText("PLA filament, black, 1 kg")).toBeTruthy();
  });
  it("filters to low stock without including out of stock", async () => {
    stub(); render(<InventoryPage />);
    fireEvent.change(await screen.findByLabelText("Stock"), { target: { value: "low" } });
    expect(screen.queryByText("Keyring, 25 mm")).toBeNull();
    expect(screen.getByText("PLA filament, black, 1 kg")).toBeTruthy();
    expect(screen.queryByText("PLA filament, tan, 1 kg")).toBeNull();
  });
  it("offers to clear filters when nothing matches", async () => {
    stub(); render(<InventoryPage />);
    fireEvent.change(await screen.findByLabelText("Search"), { target: { value: "zzz" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("Keyring, 25 mm")).toBeTruthy();
  });
  it("confirms a delete by name, deletes once and toasts", async () => {
    stub(); render(<InventoryPage />);
    fireEvent.click(within(await rowOf("Keyring, 25 mm")).getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("alertdialog", { name: "Delete Keyring, 25 mm?" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
    const confirm = screen.getByRole("button", { name: "Delete part" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Part deleted"));
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
    expect(screen.queryByText("Keyring, 25 mm")).toBeNull();
  });
  it("keeps the part and toasts an error when the delete fails", async () => {
    stub({ deleteStatus: 409 }); render(<InventoryPage />);
    fireEvent.click(within(await rowOf("Keyring, 25 mm")).getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete part" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't delete the part. Try again."));
    expect(screen.getByText("Keyring, 25 mm")).toBeTruthy();
  });
  it("shows a dash when a part has no location", async () => {
    stub(); render(<InventoryPage />);
    expect(within(await rowOf("Keyring, 25 mm")).getByText("—")).toBeTruthy();
  });
  it("invites adding the first part when there are none", async () => {
    stub({ list: [] }); render(<InventoryPage />);
    expect(await screen.findByText("No parts yet")).toBeTruthy();
  });
});
