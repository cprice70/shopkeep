import { relations, sql } from "drizzle-orm";
import {
  pgTable,
  text,
  timestamp,
  integer,
  bigint,
  decimal,
  boolean,
  pgEnum,
  uniqueIndex,
  index,
  primaryKey,
  check,
} from "drizzle-orm/pg-core";
import { createId } from "@paralleldrive/cuid2";

/**
 * Enums
 */
export const roleEnum = pgEnum("role", ["owner", "staff"]);
export const channelEnum = pgEnum("channel", [
  "amazon",
  "etsy",
  "walmart",
  "tiktok",
  "in_person",
  "shopify",
  "shipstation",
]);
export const orderSourceEnum = pgEnum("order_source", ["shopify", "shipstation", "sync_service"]);
export const shipmentStatusEnum = pgEnum("shipment_status", [
  "pending",
  "shipped",
  "delivered",
]);

/**
 * Tables
 */

/**
 * Organizations - Multi-tenant root (Better Auth organization plugin)
 */
export const organizations = pgTable(
  "organizations",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    logo: text("logo"),
    metadata: text("metadata"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at")
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    slugUnique: uniqueIndex("organizations_slug_unique").on(table.slug),
  })
);

/**
 * Users - identities managed by Better Auth. Organization membership lives in `members`.
 */
export const users = pgTable(
  "users",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    email: text("email").notNull(),
    name: text("name").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    /** Set by the two-factor plugin once the first authenticator code is accepted. */
    twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    emailUnique: uniqueIndex("users_email_unique").on(table.email),
  })
);

/**
 * Better Auth sessions. activeOrganizationId is set by the organization plugin.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    activeOrganizationId: text("active_organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    tokenUnique: uniqueIndex("sessions_token_unique").on(table.token),
    userIdx: index("sessions_user_idx").on(table.userId),
  })
);

/**
 * Better Auth accounts. The email/password credential (hashed) lives in `password`.
 */
export const accounts = pgTable(
  "accounts",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("accounts_user_idx").on(table.userId),
  })
);

/**
 * Passkeys (WebAuthn credentials) from Better Auth's passkey plugin. Property
 * names match the plugin's model, hence credentialID.
 */
export const passkeys = pgTable(
  "passkeys",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    aaguid: text("aaguid"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => ({
    credentialUnique: uniqueIndex("passkeys_credential_id_unique").on(table.credentialID),
    userIdx: index("passkeys_user_idx").on(table.userId),
  })
);

/**
 * Authenticator-app setup from Better Auth's two-factor plugin: the secret and
 * backup codes (both stored encrypted) and the wrong-code lockout counters.
 */
export const twoFactors = pgTable(
  "two_factors",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: timestamp("locked_until"),
  },
  (table) => ({
    userIdx: index("two_factors_user_idx").on(table.userId),
    secretIdx: index("two_factors_secret_idx").on(table.secret),
  })
);

/**
 * Better Auth verification tokens (email verification, password reset).
 */
export const verifications = pgTable(
  "verifications",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    identifierIdx: index("verifications_identifier_idx").on(table.identifier),
  })
);

/**
 * Organization members (Better Auth organization plugin).
 */
export const members = pgTable(
  "members",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: roleEnum("role").notNull().default("staff"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    orgUserUnique: uniqueIndex("members_organization_id_user_id_unique").on(table.organizationId, table.userId),
    userIdx: index("members_user_idx").on(table.userId),
  })
);

/**
 * Pending, accepted, rejected or canceled invitations (Better Auth organization plugin).
 */
export const invitations = pgTable(
  "invitations",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: roleEnum("role"),
    status: text("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at").notNull(),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    orgIdx: index("invitations_organization_id_idx").on(table.organizationId),
    emailIdx: index("invitations_email_idx").on(table.email),
  })
);

/**
 * Better Auth rate-limit counters. Database storage because Vercel instances share no memory.
 */
export const rateLimits = pgTable("rate_limits", {
  id: text("id")
    .primaryKey()
    .notNull()
    .$defaultFn(() => createId()),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/**
 * Parts - Inventory items used in products (BOM components)
 */
export const parts = pgTable(
  "parts",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sku: text("sku").notNull(),
    unit: text("unit").notNull().default("unit"),
    qtyOnHand: integer("qty_on_hand").notNull().default(0),
    reorderThreshold: integer("reorder_threshold").notNull().default(0),
    location: text("location"),
    cost: decimal("cost", { precision: 10, scale: 2 }).notNull().default("0"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueSkuPerOrg: uniqueIndex("parts_organization_id_sku_unique").on(
      table.organizationId,
      table.sku
    ),
  })
);

/**
 * Products - Sellable items listed on various channels
 */
export const products = pgTable(
  "products",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sku: text("sku").notNull(),
    description: text("description"),
    category: text("category"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueSkuPerOrg: uniqueIndex("products_organization_id_sku_unique").on(
      table.organizationId,
      table.sku
    ),
  })
);

/**
 * Product Parts - Bill of Materials (BOM) linking products to parts
 * Tracks how many of each part is needed per product
 * Deductions are tracked but not auto-executed (phase 2+)
 */
export const productParts = pgTable(
  "product_parts",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    partId: text("part_id")
      .notNull()
      .references(() => parts.id, { onDelete: "cascade" }),
    qtyRequired: integer("qty_required").notNull().default(1),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueProductPart: uniqueIndex(
      "product_parts_product_id_part_id_unique"
    ).on(table.productId, table.partId),
  })
);

/**
 * Product Channels - Marketplace listings for a product
 * Each row is one channel (marketplace) a product is sold on, with its own
 * price, stock, reorder threshold, sales count, and status.
 */
export const productChannels = pgTable(
  "product_channels",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    channel: channelEnum("channel").notNull(),
    salePrice: decimal("sale_price", { precision: 10, scale: 2 }).notNull(),
    qtyOnHand: integer("qty_on_hand").notNull().default(0),
    reorderThreshold: integer("reorder_threshold").notNull().default(0),
    totalSales: integer("total_sales").notNull().default(0),
    status: text("status").notNull().default("active"),
    // Shopify's numeric product id (as a string) for "shopify" listings, so
    // id-only products/delete webhooks can find the rows to remove.
    externalProductId: text("external_product_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueProductChannel: uniqueIndex(
      "product_channels_product_id_channel_unique"
    ).on(table.productId, table.channel),
    externalProductIdIdx: index(
      "product_channels_org_channel_external_product_id_idx"
    ).on(table.organizationId, table.channel, table.externalProductId),
  })
);

/**
 * Shopify Connections - Links an organization to a Shopify store for
 * ongoing product sync. One connection per organization. accessToken and
 * refreshToken are stored encrypted (lib/credential-encryption.ts), enforced
 * by CHECK constraints.
 */
export const shopifyConnections = pgTable(
  "shopify_connections",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    shopDomain: text("shop_domain").notNull(),
    accessToken: text("access_token").notNull(),
    // Expiring offline token state. Null for a connection that still holds
    // a legacy non-expiring token, which lib/shopify-access-token.ts
    // migrates on first use.
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshToken: text("refresh_token"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    // Set when Shopify rejects a refresh or migration; cleared by OAuth.
    reauthorizationRequiredAt: timestamp("reauthorization_required_at"),
    connectedAt: timestamp("connected_at").notNull().defaultNow(),
    lastSyncedAt: timestamp("last_synced_at").notNull().defaultNow(),
    lastOrderSyncedAt: timestamp("last_order_synced_at"),
    ordersBackfilledAt: timestamp("orders_backfilled_at"),
    ordersScopeGranted: boolean("orders_scope_granted").notNull().default(false),
  },
  (table) => ({
    uniqueOrgConnection: uniqueIndex(
      "shopify_connections_organization_id_unique"
    ).on(table.organizationId),
    uniqueShopDomain: uniqueIndex(
      "shopify_connections_shop_domain_unique"
    ).on(table.shopDomain),
    // 'enc:v1:' = ENCRYPTED_CREDENTIAL_PREFIX in lib/credential-encryption.ts
    accessTokenEncrypted: check(
      "shopify_connections_access_token_encrypted",
      sql`${table.accessToken} LIKE 'enc:v1:%'`
    ),
    refreshTokenEncrypted: check(
      "shopify_connections_refresh_token_encrypted",
      sql`${table.refreshToken} IS NULL OR ${table.refreshToken} LIKE 'enc:v1:%'`
    ),
  })
);

/**
 * ShipStation Connections - Links an organization to a ShipStation account
 * for order sync. One connection per organization, mutually exclusive with
 * a Shopify connection (enforced at the route layer). apiKey/apiSecret are
 * stored encrypted (lib/credential-encryption.ts), enforced by CHECK
 * constraints.
 */
export const shipstationConnections = pgTable(
  "shipstation_connections",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    apiKey: text("api_key").notNull(),
    apiSecret: text("api_secret").notNull(),
    status: text("status").notNull().default("connected"),
    connectedAt: timestamp("connected_at").notNull().defaultNow(),
    lastOrderSyncedAt: timestamp("last_order_synced_at"),
    ordersBackfilledAt: timestamp("orders_backfilled_at"),
  },
  (table) => ({
    uniqueOrgConnection: uniqueIndex(
      "shipstation_connections_organization_id_unique"
    ).on(table.organizationId),
    // 'enc:v1:' = ENCRYPTED_CREDENTIAL_PREFIX in lib/credential-encryption.ts
    apiKeyEncrypted: check(
      "shipstation_connections_api_key_encrypted",
      sql`${table.apiKey} LIKE 'enc:v1:%'`
    ),
    apiSecretEncrypted: check(
      "shipstation_connections_api_secret_encrypted",
      sql`${table.apiSecret} LIKE 'enc:v1:%'`
    ),
  })
);

/**
 * Sync Service Connections - Links an organization to a subscription on the
 * shared marketplace sync service (Amazon and Etsy orders/listings). One
 * connection per organization. pullToken/signingSecret are stored encrypted
 * (lib/credential-encryption.ts), enforced by CHECK constraints, same as the
 * two connection tables above. cursor is the feed's own position, not a
 * timestamp -- advanced only after a page's writes are applied.
 */
export const syncServiceConnections = pgTable(
  "sync_service_connections",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    serviceUrl: text("service_url").notNull(),
    subscriptionId: text("subscription_id").notNull(),
    pullToken: text("pull_token").notNull(),
    signingSecret: text("signing_secret").notNull(),
    cursor: bigint("cursor", { mode: "number" }).notNull().default(0),
    // Bumped with every cursor reset (ownership flip, reconnect). A pull
    // only advances the cursor if the epoch it started under is still
    // current, so a reset that lands mid-pull is never overwritten.
    feedEpoch: integer("feed_epoch").notNull().default(0),
    lastPulledAt: timestamp("last_pulled_at"),
    lastEventAt: timestamp("last_event_at"),
    reauthorizationRequiredAt: timestamp("reauthorization_required_at"),
    connectedAt: timestamp("connected_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueOrgConnection: uniqueIndex(
      "sync_service_connections_organization_id_unique"
    ).on(table.organizationId),
    // 'enc:v1:' = ENCRYPTED_CREDENTIAL_PREFIX in lib/credential-encryption.ts
    pullTokenEncrypted: check(
      "sync_service_connections_pull_token_encrypted",
      sql`${table.pullToken} LIKE 'enc:v1:%'`
    ),
    signingSecretEncrypted: check(
      "sync_service_connections_signing_secret_encrypted",
      sql`${table.signingSecret} LIKE 'enc:v1:%'`
    ),
  })
);

/**
 * Channel Order Owners - Which order source a channel's orders are ingested
 * from, per organization. The orders unique key includes source, so two
 * sources delivering the same marketplace order would store it twice; the
 * owner is the only source whose orders for that channel are kept. A
 * channel with no row falls back to lib/order-ownership.ts's default
 * (ShipStation while connected, otherwise the sync service). Rows exist to
 * cut a channel over from ShipStation to the sync service one at a time.
 */
export const channelOrderOwners = pgTable(
  "channel_order_owners",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    channel: channelEnum("channel").notNull(),
    owner: orderSourceEnum("owner").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueOrgChannel: uniqueIndex(
      "channel_order_owners_organization_id_channel_unique"
    ).on(table.organizationId, table.channel),
  })
);

/**
 * Sync Service Listings - Mirror of every marketplace listing the sync
 * service reports for this organization (Amazon and Etsy). Rows are matched
 * to a local product by SKU at apply time; a match's productId, together
 * with every other non-removed listing on the same product and channel,
 * feeds the qty_on_hand/status/external_product_id aggregate on the
 * corresponding product_channels row (lib/sync-service-aggregate.ts).
 * product_channels rows are never created from here -- sale_price and
 * reorder_threshold are merchant-owned and the feed carries neither.
 */
export const syncServiceListings = pgTable(
  "sync_service_listings",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    channel: channelEnum("channel").notNull(),
    // "" is legal -- Etsy allows a listing with no SKU. An empty SKU never
    // matches a product (see applyListingUpserted in lib/sync-service-aggregate.ts).
    externalSku: text("external_sku").notNull(),
    externalVariantId: text("external_variant_id").notNull(),
    externalId: text("external_id"),
    title: text("title"),
    barcode: text("barcode"),
    // Null for Amazon FBA, which is not the same as zero -- see the SUM in
    // lib/sync-service-aggregate.ts, which ignores nulls rather than
    // zeroing the product.
    quantity: integer("quantity"),
    status: text("status"),
    productId: text("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    lastSeenAt: timestamp("last_seen_at").notNull(),
    removedAt: timestamp("removed_at"),
  },
  (table) => ({
    uniqueListing: uniqueIndex(
      "sync_service_listings_org_channel_sku_variant_unique"
    ).on(table.organizationId, table.channel, table.externalSku, table.externalVariantId),
  })
);

/**
 * License Documents - Legal/licensing documents per product or organization
 */
export const licenseDocs = pgTable("license_docs", {
  id: text("id")
    .primaryKey()
    .notNull()
    .$defaultFn(() => createId()),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" }),
  productId: text("product_id").references(() => products.id, {
    onDelete: "cascade",
  }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Shipments - Order shipments and delivery tracking
 */
export const shipments = pgTable(
  "shipments",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    qty: integer("qty").notNull().default(1),
    status: shipmentStatusEnum("status").notNull().default("pending"),
    channel: channelEnum("channel").notNull(),
    trackingNumber: text("tracking_number"),
    shipDate: timestamp("ship_date"),
    deliveryDate: timestamp("delivery_date"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueProductShipment: uniqueIndex(
      "shipments_organization_id_product_id_channel_unique"
    ).on(table.organizationId, table.productId, table.channel),
  })
);

/**
 * Orders - Synced orders from sales channels (Shopify, ShipStation, and the
 * marketplace sync service). Additive/read-mostly: does not affect
 * product_channels.totalSales or shipments, which remain independently
 * maintained.
 */
export const orders = pgTable(
  "orders",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .$defaultFn(() => createId()),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    source: orderSourceEnum("source").notNull().default("shopify"),
    channel: channelEnum("channel").notNull(),
    externalOrderId: text("external_order_id").notNull(),
    orderNumber: text("order_number").notNull(),
    financialStatus: text("financial_status"),
    fulfillmentStatus: text("fulfillment_status"),
    totalPrice: decimal("total_price", { precision: 10, scale: 2 }).notNull(),
    currency: text("currency").notNull(),
    orderedAt: timestamp("ordered_at").notNull(),
    cancelledAt: timestamp("cancelled_at"),
    shipBy: timestamp("ship_by"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => ({
    uniqueExternalOrder: uniqueIndex(
      "orders_organization_id_source_external_order_id_unique"
    ).on(table.organizationId, table.source, table.externalOrderId),
  })
);

/**
 * Order Line Items - Per-product lines within a synced order. productId is
 * nullable and uses onDelete "set null" (not "cascade" like other product
 * references) so deleting a product never deletes order history — the
 * line item just becomes unlinked, same as an unmatched-SKU line item.
 */
export const orderLineItems = pgTable("order_line_items", {
  id: text("id")
    .primaryKey()
    .notNull()
    .$defaultFn(() => createId()),
  orderId: text("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: text("product_id").references(() => products.id, {
    onDelete: "set null",
  }),
  sku: text("sku").notNull(),
  quantity: integer("quantity").notNull(),
  price: decimal("price", { precision: 10, scale: 2 }).notNull(),
  title: text("title").notNull(),
  // Who ships the line: "mfn" (the merchant) or "fba" (the marketplace, from its
  // own warehouse). Null when the source does not say, which is treated as merchant.
  fulfillment: text("fulfillment"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * Relations for Drizzle query helpers
 */

export const organizationsRelations = relations(organizations, ({ many }) => ({
  members: many(members),
  invitations: many(invitations),
  parts: many(parts),
  products: many(products),
  productParts: many(productParts),
  productChannels: many(productChannels),
  licenseDocs: many(licenseDocs),
  shipments: many(shipments),
  shopifyConnections: many(shopifyConnections),
  shipstationConnections: many(shipstationConnections),
  syncServiceConnections: many(syncServiceConnections),
  syncServiceListings: many(syncServiceListings),
  orders: many(orders),
}));

export const usersRelations = relations(users, ({ many }) => ({
  members: many(members),
}));

export const membersRelations = relations(members, ({ one }) => ({
  organization: one(organizations, {
    fields: [members.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [members.userId],
    references: [users.id],
  }),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  organization: one(organizations, {
    fields: [invitations.organizationId],
    references: [organizations.id],
  }),
  inviter: one(users, {
    fields: [invitations.inviterId],
    references: [users.id],
  }),
}));

export const partsRelations = relations(parts, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [parts.organizationId],
    references: [organizations.id],
  }),
  productParts: many(productParts),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [products.organizationId],
    references: [organizations.id],
  }),
  productParts: many(productParts),
  productChannels: many(productChannels),
  licenseDocs: many(licenseDocs),
  shipments: many(shipments),
}));

export const productPartsRelations = relations(
  productParts,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [productParts.organizationId],
      references: [organizations.id],
    }),
    product: one(products, {
      fields: [productParts.productId],
      references: [products.id],
    }),
    part: one(parts, {
      fields: [productParts.partId],
      references: [parts.id],
    }),
  })
);

export const productChannelsRelations = relations(
  productChannels,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [productChannels.organizationId],
      references: [organizations.id],
    }),
    product: one(products, {
      fields: [productChannels.productId],
      references: [products.id],
    }),
  })
);

export const shopifyConnectionsRelations = relations(
  shopifyConnections,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [shopifyConnections.organizationId],
      references: [organizations.id],
    }),
  })
);

export const shipstationConnectionsRelations = relations(
  shipstationConnections,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [shipstationConnections.organizationId],
      references: [organizations.id],
    }),
  })
);

export const syncServiceConnectionsRelations = relations(
  syncServiceConnections,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [syncServiceConnections.organizationId],
      references: [organizations.id],
    }),
  })
);

export const licenseDocsRelations = relations(licenseDocs, ({ one }) => ({
  organization: one(organizations, {
    fields: [licenseDocs.organizationId],
    references: [organizations.id],
  }),
  product: one(products, {
    fields: [licenseDocs.productId],
    references: [products.id],
  }),
}));

export const shipmentsRelations = relations(shipments, ({ one }) => ({
  organization: one(organizations, {
    fields: [shipments.organizationId],
    references: [organizations.id],
  }),
  product: one(products, {
    fields: [shipments.productId],
    references: [products.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [orders.organizationId],
    references: [organizations.id],
  }),
  lineItems: many(orderLineItems),
}));

export const orderLineItemsRelations = relations(orderLineItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderLineItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderLineItems.productId],
    references: [products.id],
  }),
}));

export const syncServiceListingsRelations = relations(
  syncServiceListings,
  ({ one }) => ({
    organization: one(organizations, {
      fields: [syncServiceListings.organizationId],
      references: [organizations.id],
    }),
    product: one(products, {
      fields: [syncServiceListings.productId],
      references: [products.id],
    }),
  })
);
