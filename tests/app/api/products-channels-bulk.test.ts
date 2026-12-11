import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const mockBulkAdd = vi.fn();

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  requireAuth: vi.fn().mockResolvedValue({ organizationId: "org-1", role: "staff" }),
}));
vi.mock("@/lib/product-channels", () => ({
  bulkAddProductChannel: (...args: unknown[]) => mockBulkAdd(...args),
}));

const { POST } = await import("@/app/api/products/channels/bulk/route");

function request(body: unknown) {
  return new NextRequest("http://localhost/api/products/channels/bulk", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

const valid = { productIds: ["p1"], channel: "etsy", salePrice: "12.50" };

describe("POST /api/products/channels/bulk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockBulkAdd.mockResolvedValue({ created: 1, skipped: 0 });
  });

  it("accepts a valid request", async () => {
    const response = await POST(request(valid));
    expect(response.status).toBeLessThan(300);
    expect(mockBulkAdd).toHaveBeenCalled();
  });

  it.each(["-5", "abc", "0"])("rejects the sale price %j", async (salePrice) => {
    const response = await POST(request({ ...valid, salePrice }));
    expect(response.status).toBe(400);
    expect(mockBulkAdd).not.toHaveBeenCalled();
  });

  it("rejects more products than one request may change", async () => {
    const productIds = Array.from({ length: 501 }, (_, i) => `p${i}`);
    const response = await POST(request({ ...valid, productIds }));
    expect(response.status).toBe(400);
    expect(mockBulkAdd).not.toHaveBeenCalled();
  });

  it("says why a zero price was rejected, in words the form can show", async () => {
    const response = await POST(request({ ...valid, salePrice: "0" }));
    expect((await response.json()).error).toBe("Enter an amount greater than zero.");
  });

  it("says how many products one request may change", async () => {
    const productIds = Array.from({ length: 501 }, (_, i) => `p${i}`);
    const response = await POST(request({ ...valid, productIds }));
    expect((await response.json()).error).toBe("Select at most 500 products at a time.");
  });
});
