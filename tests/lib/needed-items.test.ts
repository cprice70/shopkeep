import { describe, it, expect } from "vitest";
import { addStock, fillByOrder, summarizeShortfall, sumNeededItems, type NeededLine } from "@/lib/needed-items";

function line(overrides: Partial<NeededLine>): NeededLine {
  return {
    sku: "PUG-1",
    quantity: 1,
    lineTitle: "",
    productName: null,
    shopifyTitle: null,
    ...overrides,
  };
}

describe("sumNeededItems", () => {
  it("adds up the same SKU across orders and channels", () => {
    const items = sumNeededItems([
      line({ sku: "PUG-1", quantity: 2 }),
      line({ sku: "PUG-1", quantity: 3 }),
    ]);

    expect(items).toEqual([{ sku: "PUG-1", name: "PUG-1", quantity: 5 }]);
  });

  it("keeps variants with different SKUs apart even when their products share a name", () => {
    const items = sumNeededItems([
      line({ sku: "CEDAR-RW", productName: "Cedar Eyeglass Holder", shopifyTitle: "Cedar Eyeglass Holder — Red & White" }),
      line({ sku: "CEDAR-TRI", productName: "Cedar Eyeglass Holder", shopifyTitle: "Cedar Eyeglass Holder — Tri-Color" }),
    ]);

    expect(items.map((item) => item.name)).toEqual([
      "Cedar Eyeglass Holder — Red & White",
      "Cedar Eyeglass Holder — Tri-Color",
    ]);
  });

  it("names a row by its Shopify listing, then its product, then the order line, then the SKU", () => {
    const items = sumNeededItems([
      line({ sku: "A", shopifyTitle: "Shopify name", productName: "Product name", lineTitle: "Line title" }),
      line({ sku: "B", productName: "Product name", lineTitle: "Line title" }),
      line({ sku: "C", lineTitle: "Line title" }),
      line({ sku: "D" }),
    ]);

    expect(Object.fromEntries(items.map((item) => [item.sku, item.name]))).toEqual({
      A: "Shopify name",
      B: "Product name",
      C: "Line title",
      D: "D",
    });
  });

  it("takes a name from any line of the SKU when the first line has none", () => {
    const items = sumNeededItems([
      line({ sku: "PUG-1" }),
      line({ sku: "PUG-1", productName: "Pug Eyeglass Holder" }),
    ]);

    expect(items[0]!.name).toBe("Pug Eyeglass Holder");
  });

  it("lists the largest quantity first, then by name", () => {
    const items = sumNeededItems([
      line({ sku: "B", productName: "Beagle", quantity: 1 }),
      line({ sku: "P", productName: "Pug", quantity: 5 }),
      line({ sku: "A", productName: "Akita", quantity: 1 }),
    ]);

    expect(items.map((item) => item.name)).toEqual(["Pug", "Akita", "Beagle"]);
  });

  it("returns an empty list when nothing is pending", () => {
    expect(sumNeededItems([])).toEqual([]);
  });
});

const item = (sku: string, quantity: number, name = sku) => ({ sku, name, quantity });

describe("addStock", () => {
  it("derives have and short from the left-to-sell number", () => {
    const [row] = addStock([item("CDR-TRI-01", 4)], new Map([["CDR-TRI-01", -3]]));
    expect(row).toMatchObject({ left: -3, have: 1, short: 3 });
  });
  it("is not short when left-to-sell is zero or more", () => {
    expect(addStock([item("A", 5)], new Map([["A", 0]]))[0]).toMatchObject({ have: 5, short: 0 });
    expect(addStock([item("A", 5)], new Map([["A", 17]]))[0]).toMatchObject({ have: 22, short: 0 });
  });
  it("never asks to print more than the orders need", () => {
    expect(addStock([item("A", 2)], new Map([["A", -10]]))[0]).toMatchObject({ have: 0, short: 2 });
  });
  it("leaves stock unknown for a SKU with no reporting listing", () => {
    expect(addStock([item("DRG", 3)], new Map())[0]).toMatchObject({ left: null, have: null, short: 0 });
  });
  it("never matches an empty SKU to a listing", () => {
    expect(addStock([item("", 1, "Custom item")], new Map([["", 9]]))[0]).toMatchObject({ have: null, short: 0 });
  });
  it("sorts short rows first by amount short, then by need, then by name", () => {
    const rows = addStock(
      [item("B", 9), item("A", 9), item("S1", 3), item("S2", 4), item("U", 20)],
      new Map([["B", 5], ["A", 5], ["S1", -2], ["S2", -3]])
    );
    expect(rows.map((r) => r.sku)).toEqual(["S2", "S1", "U", "A", "B"]);
  });
});

describe("summarizeShortfall", () => {
  it("counts short products and units to print", () => {
    const rows = addStock([item("S1", 3), item("S2", 4), item("OK", 2), item("U", 1)], new Map([["S1", -2], ["S2", -3], ["OK", 4]]));
    expect(summarizeShortfall(rows)).toEqual({ shortItems: 2, unitsToPrint: 5 });
  });
  it("is zero when nothing is short", () => {
    expect(summarizeShortfall([])).toEqual({ shortItems: 0, unitsToPrint: 0 });
  });
});

describe("fillByOrder", () => {
  const rows = addStock([item("S1", 3), item("OK", 2), item("U", 1)], new Map([["S1", -2], ["OK", 4]]));
  it("totals units per order and blocks orders holding a short SKU", () => {
    expect(fillByOrder([
      { orderId: "o1", lines: [{ sku: "S1", quantity: 2 }, { sku: "OK", quantity: 1 }] },
      { orderId: "o2", lines: [{ sku: "OK", quantity: 1 }] },
    ], rows)).toEqual([
      { id: "o1", itemCount: 3, blocked: true },
      { id: "o2", itemCount: 1, blocked: false },
    ]);
  });
  it("does not block an order whose stock is only unknown", () => {
    expect(fillByOrder([{ orderId: "o3", lines: [{ sku: "U", quantity: 1 }] }], rows)[0].blocked).toBe(false);
  });
});
