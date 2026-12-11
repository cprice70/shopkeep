import { and, desc, eq, gt, sql } from "drizzle-orm";
import { invitations, organizations, users } from "@/drizzle/schema";
import type { Database } from "./create-auth";

export interface PendingInvitation {
  id: string;
  email: string;
  organizationName: string;
  inviterName: string;
}

/** Looks up an unexpired pending invitation for the public accept page (no session required). */
export async function findPendingInvitation(db: Database, id: string): Promise<PendingInvitation | null> {
  const [row] = await db
    .select({
      id: invitations.id,
      email: invitations.email,
      organizationName: organizations.name,
      inviterName: users.name,
    })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .innerJoin(users, eq(users.id, invitations.inviterId))
    .where(and(eq(invitations.id, id), eq(invitations.status, "pending"), gt(invitations.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

/** Pending, unexpired invitations for an email (case-insensitive), newest first — for onboarding. */
export async function findPendingInvitationsForEmail(db: Database, email: string): Promise<PendingInvitation[]> {
  return db
    .select({
      id: invitations.id,
      email: invitations.email,
      organizationName: organizations.name,
      inviterName: users.name,
    })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .innerJoin(users, eq(users.id, invitations.inviterId))
    .where(
      and(
        sql`lower(${invitations.email}) = lower(${email})`,
        eq(invitations.status, "pending"),
        gt(invitations.expiresAt, new Date())
      )
    )
    .orderBy(desc(invitations.createdAt));
}
