"use client";

import { passkeyClient } from "@better-auth/passkey/client";
import { organizationClient, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { ac, roles } from "./permissions";

export const authClient = createAuthClient({
  // No onTwoFactorRedirect: the login form sends people to the code screen itself so it can carry `next`.
  plugins: [organizationClient({ ac, roles }), passkeyClient(), twoFactorClient()],
});
