// @vitest-environment node
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { validationErrorResponse } from "@/lib/validation-response";

describe("validationErrorResponse", () => {
  const schema = z.object({
    name: z.string().min(1, "Name is required"),
    qty: z.number().int().nonnegative("Quantity must be zero or more"),
  });

  it("returns a 400 whose error is the first problem's message, so forms can show it as is", async () => {
    const result = schema.safeParse({ name: "", qty: -1 });
    if (result.success) throw new Error("expected the parse to fail");

    const response = validationErrorResponse(result.error);

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe("Name is required");
    expect(body.details).toHaveLength(2);
  });
});
