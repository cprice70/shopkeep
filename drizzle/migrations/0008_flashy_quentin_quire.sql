CREATE TYPE "public"."order_source" AS ENUM('shopify', 'shipstation');--> statement-breakpoint
ALTER TYPE "public"."channel" ADD VALUE 'shipstation';--> statement-breakpoint
CREATE TABLE "shipstation_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"api_key" text NOT NULL,
	"api_secret" text NOT NULL,
	"status" text DEFAULT 'connected' NOT NULL,
	"connected_at" timestamp DEFAULT now() NOT NULL,
	"last_order_synced_at" timestamp,
	"orders_backfilled_at" timestamp
);
--> statement-breakpoint
DROP INDEX "orders_organization_id_channel_external_order_id_unique";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "source" "order_source" DEFAULT 'shopify' NOT NULL;--> statement-breakpoint
ALTER TABLE "shipstation_connections" ADD CONSTRAINT "shipstation_connections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shipstation_connections_organization_id_unique" ON "shipstation_connections" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_organization_id_source_external_order_id_unique" ON "orders" USING btree ("organization_id","source","external_order_id");