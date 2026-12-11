import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PullList } from "@/components/dashboard/PullList";

afterEach(() => cleanup());

const comb = { name: "Cable Comb", sku: "CC-8-BLK", quantity: 3, left: 9, have: 12, short: 0 };

describe("PullList", () => {
  it("shows the quantity, name, SKU and shelf count", () => {
    render(<PullList items={[comb]} />);
    expect(screen.getByRole("heading", { level: 2, name: "Pull these" })).toBeTruthy();
    const row = screen.getByRole("listitem");
    expect(within(row).getByText("3")).toBeTruthy();
    expect(within(row).getByText("Cable Comb")).toBeTruthy();
    expect(within(row).getByText("CC-8-BLK")).toBeTruthy();
    expect(within(row).getByText("12 on shelf")).toBeTruthy();
    expect(screen.queryByText(/Print/)).toBeNull();
  });
  it("marks a short row in words", () => {
    render(<PullList items={[{ ...comb, quantity: 4, left: -3, have: 1, short: 3 }]} />);
    expect(screen.getByText("Print 3")).toBeTruthy();
    expect(screen.getByText("1 on shelf")).toBeTruthy();
    expect(screen.getByRole("listitem").className).toContain("is-short");
  });
  it("says Stock unknown when the count is not known", () => {
    render(<PullList items={[{ ...comb, left: null, have: null }]} />);
    expect(screen.getByText("Stock unknown")).toBeTruthy();
    expect(screen.queryByText(/Print/)).toBeNull();
  });
  it("keeps the order it is given", () => {
    render(<PullList items={[{ ...comb, name: "Second", sku: "B" }, { ...comb, name: "First", sku: "A" }]} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows[0].textContent).toContain("Second");
    expect(rows[1].textContent).toContain("First");
  });
  it("says Nothing to pull when empty", () => {
    render(<PullList items={[]} />);
    expect(screen.getByText("Nothing to pull")).toBeTruthy();
    expect(screen.getByText("No open orders need items right now.")).toBeTruthy();
  });
  it("says Pick list unavailable when it did not load", () => {
    render(<PullList items={[]} unavailable />);
    expect(screen.getByText("Pick list unavailable")).toBeTruthy();
    expect(screen.getByText("The list of items to pull did not load. Reload the page to try again.")).toBeTruthy();
  });
});
