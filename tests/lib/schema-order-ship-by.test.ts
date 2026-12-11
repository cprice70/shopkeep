import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { orders } from "@/drizzle/schema";

describe("orders.ship_by", () => {
  it("orders has a nullable ship_by timestamp", () => {
    const column = getTableColumns(orders).shipBy;
    expect(column.name).toBe("ship_by");
    expect(column.notNull).toBe(false);
    expect(column.hasDefault).toBe(false);
  });
});
