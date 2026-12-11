import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toast }));
import PartsList, { type ProductPartEntry } from "@/components/PartsList";

const entry = (qtyOnHand: number): ProductPartEntry =>
  ({ id: "pp1", partId: "part1", qtyRequired: 1, part: { id: "part1", name: "Keyring, 25 mm", sku: "KR-25", qtyOnHand } });
let calls: { url: string; method: string }[] = [];
beforeEach(() => {
  calls = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET" });
    if (String(input) === "/api/parts") return new Response(JSON.stringify([{ id: "part1", name: "Keyring, 25 mm", sku: "KR-25" }, { id: "part2", name: "Poly mailer", sku: "MAIL" }]));
    return new Response("{}");
  }) as unknown as typeof fetch;
});
afterEach(() => cleanup());

describe("PartsList", () => {
  it("confirms before removing a part, naming it, then removes once", async () => {
    const onChange = vi.fn();
    render(<PartsList productId="p1" productParts={[entry(3)]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByRole("alertdialog", { name: "Remove Keyring, 25 mm from this product?" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Remove part" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
  });
  it("badges a part that is out of stock", () => {
    render(<PartsList productId="p1" productParts={[entry(0)]} onChange={vi.fn()} />);
    expect(screen.getByText("Out of stock").className).toContain("sk-badge--danger");
  });
  it("says so when the product has no parts", () => {
    render(<PartsList productId="p1" productParts={[]} onChange={vi.fn()} />);
    expect(screen.getByText("No parts yet")).toBeTruthy();
  });
  it("offers only parts not already on the list", async () => {
    render(<PartsList productId="p1" productParts={[entry(3)]} onChange={vi.fn()} />);
    await waitFor(() => expect((screen.getByLabelText("Part") as HTMLSelectElement).options.length).toBe(1));
    expect((screen.getByLabelText("Part") as HTMLSelectElement).options[0].text).toBe("Poly mailer");
  });
});

describe("PartsList failures", () => {
  it("closes the dialog and toasts when removing fails", async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE") throw new Error("offline");
      return new Response("[]");
    }) as unknown as typeof fetch;
    render(<PartsList productId="p1" productParts={[entry(3)]} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove part" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't remove the part. Try again."));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
