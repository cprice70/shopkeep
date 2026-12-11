import type { FeedEvent, FeedPageBody } from "./sync-service-types";

/** The pull token itself is wrong or expired. Not retryable without reauthorizing. */
export class FeedAuthError extends Error {}

/** The service is unreachable, erroring, or returned something we can't parse. Retryable. */
export class FeedUnavailableError extends Error {}

export interface FeedPage {
  events: FeedEvent[];
  nextCursor: number;
  remoteTenantId: string;
}

export interface FeedClientOptions {
  serviceUrl: string;
  pullToken: string;
  fetch?: typeof globalThis.fetch;
}

export interface FeedClient {
  pull(cursor: number, limit: number): Promise<FeedPage>;
}

function isFeedPageBody(value: unknown): value is FeedPageBody {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return Array.isArray(body.events) && typeof body.next_cursor === "number" && typeof body.remote_tenant_id === "string";
}

export function createFeedClient(options: FeedClientOptions): FeedClient {
  const fetchImpl = options.fetch ?? globalThis.fetch;

  return {
    async pull(cursor: number, limit: number): Promise<FeedPage> {
      const url = new URL("/v1/feed", options.serviceUrl);
      url.searchParams.set("cursor", String(cursor));
      url.searchParams.set("limit", String(limit));

      let response: Response;
      try {
        response = await fetchImpl(url.toString(), {
          headers: { authorization: `Bearer ${options.pullToken}`, accept: "application/json" },
        });
      } catch (error) {
        throw new FeedUnavailableError(error instanceof Error ? error.message : String(error));
      }

      if (response.status === 401 || response.status === 403) {
        throw new FeedAuthError(`Sync service rejected the pull token (status ${response.status})`);
      }
      if (!response.ok) {
        throw new FeedUnavailableError(`Sync service returned status ${response.status}`);
      }

      const body: unknown = await response.json();
      if (!isFeedPageBody(body)) {
        throw new FeedUnavailableError("Sync service returned a malformed feed page");
      }

      return { events: body.events, nextCursor: body.next_cursor, remoteTenantId: body.remote_tenant_id };
    },
  };
}
