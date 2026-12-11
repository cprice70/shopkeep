import { db } from "@/lib/db";
import { shopifyConnections } from "@/drizzle/schema";
import { eq, sql } from "drizzle-orm";
import {
  assertCredentialEncryptionKey,
  decryptCredential,
  encryptCredential,
} from "@/lib/credential-encryption";
import {
  migrateToExpiringOfflineToken,
  refreshShopifyAccessToken,
  ShopifyTokenRejectedError,
  ShopifyUnauthorizedError,
  type ShopifyTokenSet,
} from "@/lib/shopify-client";

/**
 * Refresh this long before the access token expires, so it can't lapse in
 * the middle of a sync.
 */
export const ACCESS_TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

export class ShopifyReauthorizationRequiredError extends Error {
  constructor(shopDomain: string) {
    super(`Shopify connection for ${shopDomain} needs to be reauthorized`);
    this.name = "ShopifyReauthorizationRequiredError";
  }
}

type ShopifyConnection = typeof shopifyConnections.$inferSelect;

/**
 * Column values for storing a token set. Also clears any reauthorization
 * mark, since a new token set means access works again.
 */
export function encryptedTokenColumns(tokenSet: ShopifyTokenSet) {
  return {
    accessToken: encryptCredential(tokenSet.accessToken),
    accessTokenExpiresAt: tokenSet.accessTokenExpiresAt,
    refreshToken: encryptCredential(tokenSet.refreshToken),
    refreshTokenExpiresAt: tokenSet.refreshTokenExpiresAt,
    reauthorizationRequiredAt: null,
  };
}

function shopifyAppCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env.SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET must be set");
  }

  return { clientId, clientSecret };
}

/**
 * The stored access token, if it can be used as-is: the connection holds an
 * expiring token set, the token isn't within the refresh margin, and it
 * isn't the token the caller just saw rejected.
 */
function usableAccessToken(connection: ShopifyConnection, rejectedAccessToken: string | undefined): string | null {
  if (!connection.refreshToken || !connection.accessTokenExpiresAt) return null;
  if (connection.accessTokenExpiresAt.getTime() - Date.now() <= ACCESS_TOKEN_REFRESH_MARGIN_MS) return null;

  const accessToken = decryptCredential(connection.accessToken);
  return accessToken === rejectedAccessToken ? null : accessToken;
}

type GetAccessTokenOutcome = { accessToken: string } | { reauthorizationRequiredFor: string };

/**
 * Return a usable Shopify access token for a connection, refreshing it (or
 * migrating a legacy non-expiring token) when needed. Refreshes hold a row
 * lock, because Shopify requires one refresh per store at a time and each
 * refresh rotates the refresh token.
 */
export async function getShopifyAccessToken(
  connectionId: string,
  options: { rejectedAccessToken?: string } = {}
): Promise<string> {
  const connection = await db.query.shopifyConnections.findFirst({
    where: eq(shopifyConnections.id, connectionId),
  });

  if (!connection) {
    throw new Error(`Shopify connection ${connectionId} not found`);
  }

  if (connection.reauthorizationRequiredAt) {
    throw new ShopifyReauthorizationRequiredError(connection.shopDomain);
  }

  const cachedAccessToken = usableAccessToken(connection, options.rejectedAccessToken);
  if (cachedAccessToken) return cachedAccessToken;

  const outcome: GetAccessTokenOutcome = await db.transaction(async (tx) => {
    // Fail fast rather than queuing behind another worker's refresh, which
    // holds this row lock for the duration of a call to Shopify's token
    // endpoint — without this, waiters would pile up on the connection pool.
    await tx.execute(sql`SET LOCAL lock_timeout = '30s'`);

    const [locked] = await tx
      .select()
      .from(shopifyConnections)
      .where(eq(shopifyConnections.id, connectionId))
      .for("update");

    if (!locked) {
      throw new Error(`Shopify connection ${connectionId} not found`);
    }

    if (locked.reauthorizationRequiredAt) {
      return { reauthorizationRequiredFor: locked.shopDomain };
    }

    // Another request may have refreshed while this one waited for the lock.
    const refreshedMeanwhile = usableAccessToken(locked, options.rejectedAccessToken);
    if (refreshedMeanwhile) return { accessToken: refreshedMeanwhile };

    assertCredentialEncryptionKey();
    const { clientId, clientSecret } = shopifyAppCredentials();

    let tokenSet: ShopifyTokenSet;

    try {
      tokenSet = locked.refreshToken
        ? await refreshShopifyAccessToken(locked.shopDomain, clientId, clientSecret, decryptCredential(locked.refreshToken))
        : await migrateToExpiringOfflineToken(locked.shopDomain, clientId, clientSecret, decryptCredential(locked.accessToken));
    } catch (error) {
      if (!(error instanceof ShopifyTokenRejectedError)) throw error;

      await tx
        .update(shopifyConnections)
        .set({ reauthorizationRequiredAt: new Date() })
        .where(eq(shopifyConnections.id, connectionId));

      // Returned rather than thrown, so the mark commits.
      return { reauthorizationRequiredFor: locked.shopDomain };
    }

    await tx
      .update(shopifyConnections)
      .set(encryptedTokenColumns(tokenSet))
      .where(eq(shopifyConnections.id, connectionId));

    return { accessToken: tokenSet.accessToken };
  });

  if ("reauthorizationRequiredFor" in outcome) {
    throw new ShopifyReauthorizationRequiredError(outcome.reauthorizationRequiredFor);
  }

  return outcome.accessToken;
}

/**
 * Run an Admin API operation with a fresh access token. If Shopify rejects
 * the token before its stored expiry (retired early), refresh once and
 * retry. Only wrap idempotent operations.
 */
export async function withShopifyAccessToken<T>(
  connectionId: string,
  operation: (accessToken: string) => Promise<T>
): Promise<T> {
  const accessToken = await getShopifyAccessToken(connectionId);

  try {
    return await operation(accessToken);
  } catch (error) {
    if (!(error instanceof ShopifyUnauthorizedError)) throw error;

    const refreshedAccessToken = await getShopifyAccessToken(connectionId, { rejectedAccessToken: accessToken });
    return operation(refreshedAccessToken);
  }
}
