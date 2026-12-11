import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { ForbiddenError, SecondStepRequiredError, UnauthorizedError } from "@/lib/auth/guard-errors";
import { resolveSessionUser, type SessionResolution } from "@/lib/auth/membership";
import { SETUP_PATH } from "@/lib/auth/redirects";
import { ownerSecondStepRequired } from "@/lib/auth/second-step";
import { getAuth } from "@/lib/auth/server";
import type { SessionUser } from "@/types/auth";

/**
 * The current session resolution. React's `cache` dedupes it within a single server render;
 * route handlers and server actions aren't rendered, so each call there resolves fresh.
 */
export const getSession = cache(async (): Promise<SessionResolution> => {
  return resolveSessionUser(getAuth(), db, await headers(), { requireOwnerSecondStep: ownerSecondStepRequired() });
});

/**
 * Require an organization member. For API routes and server actions: throws
 * UnauthorizedError, or SecondStepRequiredError for an owner who hasn't set the
 * authenticator app up; callers turn both into responses with authErrorResponse.
 */
export async function requireAuth(): Promise<SessionUser> {
  const session = await getSession();
  if (session.status === "setup-required") throw new SecondStepRequiredError();
  if (session.status !== "member") throw new UnauthorizedError();
  return session.user;
}

/** Require the owner role. Throws ForbiddenError for staff, which authErrorResponse turns into a 403. */
export async function requireOwner(): Promise<SessionUser> {
  const user = await requireAuth();
  if (user.role !== "owner") {
    throw new ForbiddenError();
  }
  return user;
}

/** For pages that need a signed-in user who may not have an organization yet (onboarding). */
export async function requireSession(): Promise<Exclude<SessionResolution, { status: "anonymous" | "setup-required" }>> {
  const session = await getSession();
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "setup-required") redirect(SETUP_PATH);
  return session;
}

/** For dashboard pages: redirects to /login, /onboarding or authenticator setup instead of throwing. */
export async function requireActiveMember(): Promise<SessionUser> {
  const session = await getSession();
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "no-membership") redirect("/onboarding");
  if (session.status === "setup-required") redirect(SETUP_PATH);
  return session.user;
}

/** For the authenticator setup page only: the one place a blocked owner is let in. */
export async function requireSetupSession(): Promise<SessionUser> {
  const session = await getSession();
  if (session.status === "anonymous") redirect("/login");
  if (session.status === "no-membership") redirect("/onboarding");
  if (session.status === "member") redirect("/dashboard");
  return session.user;
}
