# ShopKeep

Back-office app for a small maker business that sells on several marketplaces. It keeps one view of what was ordered, what has to ship, and what parts are needed to make it.

## What it does

- **Orders in one place.** Orders are synced from Shopify directly, and from other marketplaces (Amazon, Etsy, Walmart, TikTok Shop) through a feed service. See [Order sources](#order-sources).
- **What to ship next.** A dashboard of orders waiting to ship, their ship-by dates, and a pick list that totals the units needed per SKU against stock on hand.
- **Parts and products.** Parts inventory with reorder thresholds, products with a parts list, and per-channel listings with price and stock.
- **Teams.** Each business is an organization with an owner and staff. Sign-in is email and password with optional passkeys and an authenticator app.

Every business table is scoped to an organization, so one deployment can serve several businesses.

## Stack

Next.js 15 (App Router), React 19, PostgreSQL with Drizzle ORM, Better Auth, Vitest and Playwright. Developed on Node.js 24.

## Running it locally

You need Node.js, and PostgreSQL 16 or later.

```bash
npm ci
cp .env.example .env.local
```

Fill in `.env.local`. At minimum:

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | Postgres connection string |
| `BETTER_AUTH_URL` | The URL the app is served from, e.g. `http://localhost:3000`. Passkeys are bound to this hostname. |
| `BETTER_AUTH_SECRET` | 32+ random characters: `openssl rand -hex 32` |
| `CREDENTIALS_ENCRYPTION_KEY` | Key for encrypting stored marketplace credentials: `openssl rand -base64 32` |

`.env.example` documents the rest (email, Shopify app credentials, cron secret).

Apply the migrations, then start the dev server:

```bash
set -a && . ./.env.local && set +a && npx drizzle-kit migrate
```

```bash
npm run dev
```

Sign up at `http://localhost:3000`. Without `RESEND_API_KEY` or `SMTP_URL`, verification emails are written to the server log; `.env.example` shows how to run Mailpit to catch them instead.

> `npm run build` runs `drizzle-kit migrate` before building. It migrates whatever database the environment points at, so check `DATABASE_URL` before running it.

## Order sources

- **Shopify.** Create a Shopify app, put its client ID and secret in `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`, then connect a store from Settings. Access is read-only (`read_products`, `read_orders`).
- **Feed service.** Orders and listings for other marketplaces arrive from a separate service that ShopKeep pulls from and receives signed webhooks from. That service is not part of this repository. The client in `lib/sync-service-client.ts` and the types in `lib/sync-service-types.ts` describe the contract it has to meet.
- **ShipStation.** Supported as a legacy order source, synced on a schedule.

## Scheduled sync

Three routes under `/api/cron/` pull orders for every connected organization. Each requires `Authorization: Bearer $CRON_SECRET`. `vercel.json` schedules them daily on Vercel; on other hosts, call them from any scheduler.

## Deploying

The app is built for and runs on Vercel with a Postgres database. The Vercel-specific pieces are `vercel.json` (the cron schedule), `@vercel/functions` for work that continues after a response, and the preview-URL handling in `lib/auth/env.ts`. Other hosts are untested. Set the same environment variables as locally, plus `CRON_SECRET`. If the database is reached through a connection pooler, set `DATABASE_URL_UNPOOLED` to a direct connection for migrations.

## Tests

```bash
npm test
```

Unit tests need nothing else. Tests that use a real database are skipped or fail without one:

- `TEST_DATABASE_URL` points at a migrated Postgres database for the auth tests.
- The sync and tenant-isolation tests use a database named `shopkeep_sync_test` on the same server. Create it, then run `npm run test:db:migrate`.

End-to-end tests (`npm run e2e`) need the dev server's database and Mailpit running.

`tests/app/api/tenant-isolation.test.ts` checks that no API route lets one organization read or change another's data. It fails when a new route is added without being covered or explicitly exempted.

## License

[GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a service for others, you must make your modified source available to them.
