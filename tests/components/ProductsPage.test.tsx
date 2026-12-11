import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import ProductsPage from "@/app/dashboard/products/page";

const products = [
  { id: "p1", name: "Cedar keychain, Tri-Color", sku: "CDR-TRI-01", createdAt: "2026-11-01", productChannels: [{ id: "c1", channel: "in_person" }] },
  { id: "p2", name: "Planter, small, sage", sku: "PLT-S-SAGE", createdAt: "2026-11-02", productChannels: [] },
];
let calls: { url: string; method: string; body?: string }[] = [];
function stub(opts: { deleteStatus?: number; list?: unknown[] } = {}) {
  calls = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body as string | undefined });
    if (method === "DELETE") return new Response("{}", { status: opts.deleteStatus ?? 200 });
    if (url === "/api/products/channels/bulk") return new Response(JSON.stringify({ added: 1, skipped: 0 }));
    return new Response(JSON.stringify(opts.list ?? products));
  }) as unknown as typeof fetch;
}
const rowOf = async (name: string) => (await screen.findByText(name)).closest("tr") as HTMLElement;
const deletes = () => calls.filter((c) => c.method === "DELETE").length;

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => cleanup());

describe("Products page", () => {
  it("asks before deleting, naming the product, and sends nothing yet", async () => {
    stub(); render(<ProductsPage />);
    fireEvent.click(within(await rowOf("Cedar keychain, Tri-Color")).getByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete Cedar keychain, Tri-Color?" });
    expect(dialog.textContent).toContain("This can't be undone.");
    expect(deletes()).toBe(0);
  });
  it("keeps the product when the dialog is cancelled", async () => {
    stub(); render(<ProductsPage />);
    fireEvent.click(within(await rowOf("Cedar keychain, Tri-Color")).getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep product" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText("Cedar keychain, Tri-Color")).toBeTruthy();
    expect(deletes()).toBe(0);
  });
  it("deletes once on a double click, removes the row and toasts", async () => {
    stub(); render(<ProductsPage />);
    fireEvent.click(within(await rowOf("Cedar keychain, Tri-Color")).getByRole("button", { name: "Delete" }));
    const confirm = screen.getByRole("button", { name: "Delete product" });
    fireEvent.click(confirm); fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByText("Cedar keychain, Tri-Color")).toBeNull());
    expect(deletes()).toBe(1);
    expect(toast.success).toHaveBeenCalledWith("Product deleted");
  });
  it("keeps the row and toasts an error when the delete fails", async () => {
    stub({ deleteStatus: 500 }); render(<ProductsPage />);
    fireEvent.click(within(await rowOf("Cedar keychain, Tri-Color")).getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete product" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't delete the product. Try again."));
    expect(screen.getByText("Cedar keychain, Tri-Color")).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("shows channel names as labels in badges and in the marketplace menu", async () => {
    stub(); render(<ProductsPage />);
    const row = await rowOf("Cedar keychain, Tri-Color");
    expect(within(row).getByText("In person").className).toContain("sk-badge--channel");
    expect(screen.queryByText(/in_person/)).toBeNull();
    fireEvent.click(screen.getByLabelText("Select Cedar keychain, Tri-Color"));
    expect([...(screen.getByLabelText("Marketplace") as HTMLSelectElement).options].map((o) => o.text)).toContain("In person");
  });
  it("shows the bulk bar only while something is selected and reports the result as a toast", async () => {
    stub(); render(<ProductsPage />);
    await rowOf("Cedar keychain, Tri-Color");
    expect(screen.queryByRole("button", { name: "Add to marketplace" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Select Planter, small, sage"));
    fireEvent.change(screen.getByLabelText("Marketplace"), { target: { value: "walmart" } });
    fireEvent.change(screen.getByLabelText("Sale price"), { target: { value: "14.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to marketplace" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Added Walmart to 1 product (0 already listed)"));
    const bulk = calls.find((c) => c.url === "/api/products/channels/bulk");
    expect(JSON.parse(bulk?.body ?? "{}")).toEqual({ productIds: ["p2"], channel: "walmart", salePrice: "14.50" });
  });
  it("asks for a price before adding to a marketplace", async () => {
    stub(); render(<ProductsPage />);
    await rowOf("Cedar keychain, Tri-Color");
    fireEvent.click(screen.getByLabelText("Select Planter, small, sage"));
    fireEvent.click(screen.getByRole("button", { name: "Add to marketplace" }));
    expect(screen.getByText("Enter a price like 14.50.")).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/products/channels/bulk")).toBe(false);
  });
  it("invites adding the first product when there are none", async () => {
    stub({ list: [] }); render(<ProductsPage />);
    expect(await screen.findByText("No products yet")).toBeTruthy();
  });
});

describe("Products page bulk price", () => {
  it("rejects a price that is not a plain amount", async () => {
    stub(); render(<ProductsPage />);
    await rowOf("Cedar keychain, Tri-Color");
    fireEvent.click(screen.getByLabelText("Select Planter, small, sage"));
    fireEvent.change(screen.getByLabelText("Sale price"), { target: { value: "$14.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Add to marketplace" }));
    expect(screen.getByText("Enter a price like 14.50.")).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/products/channels/bulk")).toBe(false);
  });
});
