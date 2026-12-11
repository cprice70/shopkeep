import { describe, it, expect, vi, beforeEach } from "vitest";
import { bulkAddProductChannel } from "@/lib/product-channels";
import { db } from "@/lib/db";

const mockValues = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      products: { findFirst: vi.fn() },
      productChannels: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => ({ values: mockValues })),
  },
}));

describe("bulkAddProductChannel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("adds the channel to every valid product without an existing listing", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "p1", organizationId: "org-1" })
      .mockResolvedValueOnce({ id: "p2", organizationId: "org-1" });
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined);

    const result = await bulkAddProductChannel("org-1", ["p1", "p2"], "amazon", "19.99");

    expect(result).toEqual({ added: 2, skipped: 0 });
    expect(db.insert).toHaveBeenCalledTimes(2);
    expect(mockValues).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        organizationId: "org-1",
        productId: "p1",
        channel: "amazon",
        salePrice: "19.99",
        qtyOnHand: 0,
        reorderThreshold: 0,
        status: "active",
      })
    );
  });

  it("skips a product that already has a listing for that channel", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "p1",
      organizationId: "org-1",
    });
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "existing",
    });

    const result = await bulkAddProductChannel("org-1", ["p1"], "amazon", "19.99");

    expect(result).toEqual({ added: 0, skipped: 1 });
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("drops a productId that doesn't belong to the organization", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    const result = await bulkAddProductChannel("org-1", ["foreign-id"], "amazon", "19.99");

    expect(result).toEqual({ added: 0, skipped: 0 });
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.query.productChannels.findFirst).not.toHaveBeenCalled();
  });

  it("applies custom qtyOnHand and reorderThreshold when provided", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: "p1",
      organizationId: "org-1",
    });
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);

    await bulkAddProductChannel("org-1", ["p1"], "amazon", "19.99", 10, 3);

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ qtyOnHand: 10, reorderThreshold: 3 })
    );
  });

  it("handles a batch with a mix of new, duplicate, and foreign products", async () => {
    (db.query.products.findFirst as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "p1", organizationId: "org-1" }) // new
      .mockResolvedValueOnce({ id: "p2", organizationId: "org-1" }) // duplicate
      .mockResolvedValueOnce(undefined); // foreign
    (db.query.productChannels.findFirst as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: "existing" });

    const result = await bulkAddProductChannel("org-1", ["p1", "p2", "p3"], "etsy", "9.50");

    expect(result).toEqual({ added: 1, skipped: 1 });
    expect(db.insert).toHaveBeenCalledTimes(1);
  });
});
