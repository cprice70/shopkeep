import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../drizzle/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is not set");
}

// `next dev` re-evaluates this module every time a route is compiled or hot
// reloaded. Without reusing the client, each evaluation opens a new pool that
// is never closed, and Postgres runs out of connections ("too many clients").
const globalForDb = globalThis as unknown as { shopkeepSql?: ReturnType<typeof postgres> };

const client = globalForDb.shopkeepSql ?? postgres(process.env.DATABASE_URL);
if (process.env.NODE_ENV !== "production") globalForDb.shopkeepSql = client;

export const db = drizzle(client, { schema });
