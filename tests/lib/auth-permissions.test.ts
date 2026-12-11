import { describe, it, expect } from "vitest";
import { isRoleName, roles } from "@/lib/auth/permissions";

describe("roles", () => {
  it("lets owners manage invitations and members", () => {
    expect(roles.owner.authorize({ invitation: ["create", "cancel"] }).success).toBe(true);
    expect(roles.owner.authorize({ member: ["delete"] }).success).toBe(true);
  });

  it("does not let staff invite or remove people", () => {
    expect(roles.staff.authorize({ invitation: ["create"] }).success).toBe(false);
    expect(roles.staff.authorize({ member: ["delete"] }).success).toBe(false);
  });
});

describe("isRoleName", () => {
  it("accepts owner and staff only", () => {
    expect(isRoleName("owner")).toBe(true);
    expect(isRoleName("staff")).toBe(true);
    expect(isRoleName("admin")).toBe(false);
    expect(isRoleName(undefined)).toBe(false);
  });
});
