import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";

export const ac = createAccessControl(defaultStatements);

/** Full control, including inviting and removing people. */
export const owner = ac.newRole({ ...ownerAc.statements });

/** Day-to-day work. Can't manage people or the organization. */
export const staff = ac.newRole({ ...memberAc.statements });

export const roles = { owner, staff };

export type RoleName = keyof typeof roles;

export function isRoleName(value: unknown): value is RoleName {
  return value === "owner" || value === "staff";
}
