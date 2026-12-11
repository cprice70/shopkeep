import { describe, expect, it } from "vitest";
import { ownerSecondStepRequired } from "@/lib/auth/second-step";

describe("ownerSecondStepRequired", () => {
  it("is on only for exactly \"true\"", () => {
    expect(ownerSecondStepRequired({ REQUIRE_OWNER_SECOND_STEP: "true" })).toBe(true);
  });

  it.each(["TRUE", "1", "yes", "", " true"])("is off for %j", (value) => {
    expect(ownerSecondStepRequired({ REQUIRE_OWNER_SECOND_STEP: value })).toBe(false);
  });

  it("is off when unset", () => {
    expect(ownerSecondStepRequired({})).toBe(false);
  });
});
