-- Fix Parts table: rename quantity to qtyOnHand, add missing columns
ALTER TABLE "parts" RENAME COLUMN "quantity" TO "qty_on_hand";
ALTER TABLE "parts" ADD COLUMN "unit" text DEFAULT 'unit' NOT NULL;
ALTER TABLE "parts" ADD COLUMN "reorder_threshold" integer DEFAULT 0 NOT NULL;
ALTER TABLE "parts" ADD COLUMN "location" text;

-- Fix Products table: rename price to salePrice, add missing columns
ALTER TABLE "products" RENAME COLUMN "price" TO "sale_price";
ALTER TABLE "products" ADD COLUMN "description" text;
ALTER TABLE "products" ADD COLUMN "category" text;
ALTER TABLE "products" ADD COLUMN "qty_on_hand" integer DEFAULT 0 NOT NULL;
ALTER TABLE "products" ADD COLUMN "reorder_threshold" integer DEFAULT 0 NOT NULL;
ALTER TABLE "products" ADD COLUMN "total_sales" integer DEFAULT 0 NOT NULL;
ALTER TABLE "products" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;

-- Fix ProductParts table: rename quantity to qtyRequired
ALTER TABLE "product_parts" RENAME COLUMN "quantity" TO "qty_required";

-- Fix Shipments table: Major restructuring
-- Drop existing unique constraint
DROP INDEX "shipments_organization_id_order_id_unique";

-- Drop existing foreign key constraint for organization (we'll recreate it)
ALTER TABLE "shipments" DROP CONSTRAINT "shipments_organization_id_organizations_id_fk";

-- Add new columns and rename existing ones
ALTER TABLE "shipments" ADD COLUMN "product_id" text;
ALTER TABLE "shipments" ADD COLUMN "qty" integer DEFAULT 1;
ALTER TABLE "shipments" ADD COLUMN "channel" "channel";
ALTER TABLE "shipments" RENAME COLUMN "shipped_at" TO "ship_date";
ALTER TABLE "shipments" RENAME COLUMN "delivered_at" TO "delivery_date";

-- Set product_id as NOT NULL (for existing rows, use organization_id as placeholder - they won't reference anything real)
-- This is a data migration step - in production you'd need to handle existing data properly
UPDATE "shipments" SET "product_id" = 'temp_' || id WHERE "product_id" IS NULL;
ALTER TABLE "shipments" ALTER COLUMN "product_id" SET NOT NULL;

-- Set channel as NOT NULL with a default for existing rows
UPDATE "shipments" SET "channel" = 'in_person' WHERE "channel" IS NULL;
ALTER TABLE "shipments" ALTER COLUMN "channel" SET NOT NULL;

-- Drop order_id column
ALTER TABLE "shipments" DROP COLUMN "order_id";

-- Re-add foreign key constraints
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;

-- Create new unique index
CREATE UNIQUE INDEX "shipments_organization_id_product_id_unique" ON "shipments" USING btree ("organization_id","product_id");
