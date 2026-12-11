CREATE TABLE "product_channels" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"product_id" text NOT NULL,
	"channel" "channel" NOT NULL,
	"sale_price" numeric(10, 2) NOT NULL,
	"qty_on_hand" integer DEFAULT 0 NOT NULL,
	"reorder_threshold" integer DEFAULT 0 NOT NULL,
	"total_sales" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "shipments_organization_id_product_id_unique";--> statement-breakpoint
ALTER TABLE "product_channels" ADD CONSTRAINT "product_channels_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_channels" ADD CONSTRAINT "product_channels_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_channels_product_id_channel_unique" ON "product_channels" USING btree ("product_id","channel");--> statement-breakpoint
CREATE UNIQUE INDEX "shipments_organization_id_product_id_channel_unique" ON "shipments" USING btree ("organization_id","product_id","channel");
--> statement-breakpoint
-- Backfill: one product_channels row per existing product, carrying over
-- its current channel/price/stock/status. Row id derived from the product
-- id so it's deterministic and unique without a server-side id generator.
INSERT INTO "product_channels" (
  "id", "organization_id", "product_id", "channel", "sale_price",
  "qty_on_hand", "reorder_threshold", "total_sales", "status",
  "created_at", "updated_at"
)
SELECT
  "id" || '_default', "organization_id", "id", "channel", "sale_price",
  "qty_on_hand", "reorder_threshold", "total_sales", "status",
  "created_at", "updated_at"
FROM "products";