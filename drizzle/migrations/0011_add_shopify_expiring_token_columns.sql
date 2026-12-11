ALTER TABLE "shopify_connections" ADD COLUMN "access_token_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "shopify_connections" ADD COLUMN "refresh_token" text;--> statement-breakpoint
ALTER TABLE "shopify_connections" ADD COLUMN "refresh_token_expires_at" timestamp;--> statement-breakpoint
ALTER TABLE "shopify_connections" ADD COLUMN "reauthorization_required_at" timestamp;