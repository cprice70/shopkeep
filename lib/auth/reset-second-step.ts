import { and, eq, like, sql } from "drizzle-orm";
import * as schema from "@/drizzle/schema";
import type { Database } from "./create-auth";

export type ResetResult =
  | { found: false }
  | {
      found: true;
      userId: string;
      name: string;
      email: string;
      hadAuthenticator: boolean;
      passkeysRemoved: number;
      sessionsEnded: number;
      trustedDevicesCleared: number;
    };

/**
 * Lets a locked-out person back in with just their password: turns their
 * authenticator app off and removes their backup codes, passkeys, trusted
 * devices and sessions. Their password, memberships and data are untouched.
 *
 * For the operator's reset script only. It deliberately bypasses the second
 * step, so nothing reachable from the web may call it. Sends no email; the
 * caller does. Safe to run twice.
 */
export async function resetSecondStep(db: Database, email: string): Promise<ResetResult> {
  const address = email.trim().toLowerCase();

  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, on: schema.users.twoFactorEnabled })
      .from(schema.users)
      .where(eq(sql`lower(${schema.users.email})`, address))
      .limit(1);
    if (!user) return { found: false as const };

    const authenticators = await tx.delete(schema.twoFactors).where(eq(schema.twoFactors.userId, user.id)).returning({ id: schema.twoFactors.id });
    const passkeys = await tx.delete(schema.passkeys).where(eq(schema.passkeys.userId, user.id)).returning({ id: schema.passkeys.id });
    const sessions = await tx.delete(schema.sessions).where(eq(schema.sessions.userId, user.id)).returning({ id: schema.sessions.id });
    // "Trust this device" is a verification record holding the user's id.
    const trusted = await tx
      .delete(schema.verifications)
      .where(and(eq(schema.verifications.value, user.id), like(schema.verifications.identifier, "trust-device-%")))
      .returning({ id: schema.verifications.id });
    await tx.update(schema.users).set({ twoFactorEnabled: false }).where(eq(schema.users.id, user.id));

    return {
      found: true as const,
      userId: user.id,
      name: user.name,
      email: user.email,
      hadAuthenticator: user.on || authenticators.length > 0,
      passkeysRemoved: passkeys.length,
      sessionsEnded: sessions.length,
      trustedDevicesCleared: trusted.length,
    };
  });
}
