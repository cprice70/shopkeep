ALTER TYPE "public"."order_source" ADD VALUE 'sync_service';--> statement-breakpoint
CREATE TABLE "sync_service_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"service_url" text NOT NULL,
	"subscription_id" text NOT NULL,
	"pull_token" text NOT NULL,
	"signing_secret" text NOT NULL,
	"cursor" bigint DEFAULT 0 NOT NULL,
	"last_pulled_at" timestamp,
	"last_event_at" timestamp,
	"reauthorization_required_at" timestamp,
	"connected_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sync_service_connections_pull_token_encrypted" CHECK ("sync_service_connections"."pull_token" LIKE 'enc:v1:%'),
	CONSTRAINT "sync_service_connections_signing_secret_encrypted" CHECK ("sync_service_connections"."signing_secret" LIKE 'enc:v1:%')
);
--> statement-breakpoint
CREATE TABLE "sync_service_listings" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"channel" "channel" NOT NULL,
	"external_sku" text NOT NULL,
	"external_variant_id" text NOT NULL,
	"external_id" text,
	"title" text,
	"barcode" text,
	"quantity" integer,
	"status" text,
	"product_id" text,
	"last_seen_at" timestamp NOT NULL,
	"removed_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "sync_service_connections" ADD CONSTRAINT "sync_service_connections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_service_listings" ADD CONSTRAINT "sync_service_listings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_service_listings" ADD CONSTRAINT "sync_service_listings_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sync_service_connections_organization_id_unique" ON "sync_service_connections" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_service_listings_org_channel_sku_variant_unique" ON "sync_service_listings" USING btree ("organization_id","channel","external_sku","external_variant_id");