import { waitUntil } from "@vercel/functions";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/lib/db";
import { emailTransportFromEnv } from "@/lib/email";
import { createAuth, type Auth } from "./create-auth";
import { authConfigFromEnv } from "./env";
import { ownerSecondStepRequired } from "./second-step";

const globalForAuth = globalThis as unknown as { shopkeepAuth?: Auth };

/** The app's Better Auth instance, built on first use so `next build` doesn't need auth env. */
export function getAuth(): Auth {
  globalForAuth.shopkeepAuth ??= createAuth({
    db,
    ...authConfigFromEnv(),
    email: emailTransportFromEnv(),
    background: waitUntil,
    rateLimitEnabled: process.env.NODE_ENV === "production",
    requireOwnerSecondStep: ownerSecondStepRequired(),
    plugins: [nextCookies()],
  });
  return globalForAuth.shopkeepAuth;
}
