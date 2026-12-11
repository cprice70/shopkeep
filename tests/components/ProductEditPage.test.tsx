import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p1" }), useRouter: () => ({ push }) }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import ProductDetailPage from "@/app/dashboard/products/[id]/page";

const product = { id: "p1", name: "Cedar keychain, Tri-Color", sku: "CDR-TRI-01", description: null, category: "Keychains", productChannels: [], productParts: [] };
let calls: { url: string; method: string }[] = [];
function stub(opts: { getStatus?: number; deleteStatus?: number } = {}) {
  calls = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input); const method = init?.method ?? "GET";
    calls.push({ url, method });
    if (url === "/api/parts") return new Response("[]");
    if (method === "DELETE") return new Response("{}", { status: opts.deleteStatus ?? 200 });
    return new Response(JSON.stringify(product), { status: opts.getStatus ?? 200 });
  }) as unknown as typeof fetch;
}
beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("Product edit page", () => {
  it("heads the page with the product name and SKU and links back", async () => {
    stub(); render(<ProductDetailPage />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Cedar keychain, Tri-Color");
    expect(screen.getByRole("link", { name: "Back to products" }).getAttribute("href")).toBe("/dashboard/products");
    for (const name of ["Details", "Channel listings", "Parts list"]) expect(screen.getByRole("heading", { name })).toBeTruthy();
  });
  it("deletes after confirmation and returns to the list", async () => {
    stub(); render(<ProductDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete product" }));
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Delete product" }).at(-1) as HTMLElement);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/products"));
    expect(toast.success).toHaveBeenCalledWith("Product deleted");
  });
  it("stays on the page with an error toast when the delete fails", async () => {
    stub({ deleteStatus: 500 }); render(<ProductDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete product" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Delete product" }).at(-1) as HTMLElement);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't delete the product. Try again."));
    expect(push).not.toHaveBeenCalled();
  });
  it("shows an alert when the product can't be loaded", async () => {
    stub({ getStatus: 404 }); render(<ProductDetailPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load this product.");
  });
});
