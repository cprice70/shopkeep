import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ShipList, type WaitingOrder } from "@/components/dashboard/ShipList";

afterEach(() => cleanup());

const now = new Date(2026, 11, 11, 10, 0, 0);

function at(dayOffset: number, hour: number, minute: number): string {
  return new Date(2026, 11, 11 + dayOffset, hour, minute, 0).toISOString();
}

const placed = at(-3, 10, 0);

function make(id: string, shipBy: string | null, extra: Partial<WaitingOrder> = {}): WaitingOrder {
  return { id, orderNumber: `#${id}`, channel: "shopify", orderedAt: placed, itemCount: 1, blocked: false, shipBy, ...extra };
}

const overdue = () => make("o", at(0, 9, 0));
const today = (id = "t") => make(id, at(0, 17, 0));
const tomorrow = () => make("m", at(1, 12, 0));
const later = (id = "l") => make(id, at(3, 12, 0));
const none = (id = "n", extra: Partial<WaitingOrder> = {}) => make(id, null, extra);

describe("ShipList", () => {
  it("groups orders under day labels in order", () => {
    render(<ShipList now={now} orders={[none(), later(), tomorrow(), today(), overdue()]} />);
    expect(screen.getByRole("heading", { level: 2, name: "Ship these" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Overdue",
      "Ship today",
      "Ship tomorrow",
      "Later",
      "No ship-by date",
    ]);
  });
  it("shows only the groups that have orders", () => {
    render(<ShipList now={now} orders={[today()]} />);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Ship today"]);
  });
  it("links the order number to the order", () => {
    render(<ShipList now={now} orders={[today("abc")]} />);
    expect(screen.getByRole("link", { name: "#abc" }).getAttribute("href")).toBe("/dashboard/orders/abc");
  });
  it("shows channel label and item count", () => {
    render(
      <ShipList
        now={now}
        orders={[
          today("a"),
          make("b", at(0, 17, 0), { channel: "in_person", itemCount: 2 }),
          make("c", at(0, 17, 0), { channel: "etsy", itemCount: null }),
        ]}
      />
    );
    expect(screen.getByText("In person, 2 items")).toBeTruthy();
    expect(screen.getByText("Shopify, 1 item")).toBeTruthy();
    expect(screen.getByText("Etsy")).toBeTruthy();
  });
  it("says how long an urgent order has waited", () => {
    render(<ShipList now={now} orders={[overdue(), today(), tomorrow(), none()]} />);
    expect(screen.getAllByText("waited 3 days")).toHaveLength(4);
  });
  it("gives the date for a later order", () => {
    render(<ShipList now={now} orders={[make("l", at(3, 12, 0))]} />);
    const row = screen.getByRole("listitem");
    expect(within(row).getByText("Dec 14")).toBeTruthy();
    expect(within(row).queryByText(/waited/)).toBeNull();
  });
  it("says Waiting on a print on a blocked order", () => {
    render(<ShipList now={now} orders={[today("a", ), make("b", at(0, 17, 0), { blocked: true })]} />);
    expect(screen.getAllByText("Waiting on a print")).toHaveLength(1);
  });
  it("shows every urgent order", () => {
    const orders = Array.from({ length: 9 }, (_, i) => today(`t${i}`));
    render(<ShipList now={now} orders={orders} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(9);
    expect(screen.queryByText(/more\./)).toBeNull();
  });
  it("caps Later at six and says how many more", () => {
    const orders = Array.from({ length: 8 }, (_, i) => later(`l${i}`));
    render(<ShipList now={now} orders={orders} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByText("2 more.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View all orders" }).getAttribute("href")).toBe("/dashboard/orders");
  });
  it("caps No ship-by date the same way, keeping blocked orders", () => {
    const orders = Array.from({ length: 8 }, (_, i) => none(`n${i}`, { blocked: i === 7 }));
    render(<ShipList now={now} orders={orders} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByRole("link", { name: "#n7" })).toBeTruthy();
    expect(screen.getByText("2 more.")).toBeTruthy();
  });
  it("says Nothing waiting to ship when empty", () => {
    render(<ShipList now={now} orders={[]} />);
    expect(screen.getByText("Nothing waiting to ship")).toBeTruthy();
    expect(screen.getByText("New orders appear here as they come in.")).toBeTruthy();
  });
});
