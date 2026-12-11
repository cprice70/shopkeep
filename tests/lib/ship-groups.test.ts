import { describe, expect, it } from "vitest";
import { capOrders, groupByShipBy } from "@/lib/ship-groups";

const now = new Date(2026, 11, 11, 10, 0, 0);

function at(dayOffset: number, hour: number, minute: number, second = 0): string {
  return new Date(2026, 11, 11 + dayOffset, hour, minute, second).toISOString();
}

function order(id: string, shipBy: string | null, orderedAt: string, blocked = false) {
  return { id, shipBy, orderedAt, blocked };
}

const ordered = at(-3, 8, 0);

describe("groupByShipBy", () => {
  it("puts each order in its group, in fixed order", () => {
    const orders = [
      order("none", null, ordered),
      order("later", at(2, 0, 0), ordered),
      order("tomorrow-end", at(1, 23, 59), ordered),
      order("tomorrow-start", at(1, 0, 0), ordered),
      order("today", at(0, 23, 59), ordered),
      order("overdue", at(0, 9, 59), ordered),
    ];
    const groups = groupByShipBy(orders, now);
    expect(groups.map((g) => g.key)).toEqual(["overdue", "today", "tomorrow", "later", "none"]);
    expect(groups.map((g) => g.label)).toEqual([
      "Overdue",
      "Ship today",
      "Ship tomorrow",
      "Later",
      "No ship-by date",
    ]);
    expect(groups.map((g) => g.orders.map((o) => o.id))).toEqual([
      ["overdue"],
      ["today"],
      ["tomorrow-start", "tomorrow-end"],
      ["later"],
      ["none"],
    ]);
  });

  it("leaves out empty groups", () => {
    const groups = groupByShipBy([order("a", at(3, 12, 0), ordered)], now);
    expect(groups).toHaveLength(1);
    expect(groups[0].key).toBe("later");
  });

  it("treats a ship-by that is not a real date as no date", () => {
    const orders = ["12", "soon", "2026-02-30"].map((v, i) => order(`o${i}`, v, ordered));
    const groups = groupByShipBy(orders, now);
    expect(groups.map((g) => g.key)).toEqual(["none"]);
    expect(groups[0].orders).toHaveLength(3);
  });

  it("sorts by deadline, then longest waiting", () => {
    const today = groupByShipBy(
      [
        order("late", at(0, 20, 0), at(-1, 8, 0)),
        order("early", at(0, 12, 0), at(-1, 9, 0)),
        order("same-newer", at(0, 15, 0), at(-1, 12, 0)),
        order("same-older", at(0, 15, 0), at(-2, 12, 0)),
      ],
      now
    )[0];
    expect(today.orders.map((o) => o.id)).toEqual(["early", "same-older", "same-newer", "late"]);

    const none = groupByShipBy(
      [order("new", null, at(-1, 8, 0)), order("old", null, at(-4, 8, 0))],
      now
    )[0];
    expect(none.orders.map((o) => o.id)).toEqual(["old", "new"]);
  });
});

describe("capOrders", () => {
  const make = (n: number, blockedAt: number[] = []) =>
    Array.from({ length: n }, (_, i) => ({ id: i + 1, blocked: blockedAt.includes(i + 1) }));

  it("keeps the first six and counts the rest", () => {
    const { shown, hidden } = capOrders(make(8));
    expect(shown.map((o) => o.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(hidden).toBe(2);
  });

  it("always keeps blocked orders", () => {
    const { shown, hidden } = capOrders(make(8, [7, 8]));
    expect(shown.map((o) => o.id)).toEqual([1, 2, 3, 4, 7, 8]);
    expect(hidden).toBe(2);
  });

  it("shows every blocked order even past the limit", () => {
    const { shown, hidden } = capOrders(make(9, [1, 2, 3, 4, 5, 6, 7, 8, 9]));
    expect(shown).toHaveLength(9);
    expect(hidden).toBe(0);
  });

  it("hides nothing at or under the limit", () => {
    const { shown, hidden } = capOrders(make(6));
    expect(shown).toHaveLength(6);
    expect(hidden).toBe(0);
  });
});
