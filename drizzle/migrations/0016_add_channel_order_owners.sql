CREATE TABLE "channel_order_owners" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"channel" "channel" NOT NULL,
	"owner" "order_source" NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "channel_order_owners" ADD CONSTRAINT "channel_order_owners_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "channel_order_owners_organization_id_channel_unique" ON "channel_order_owners" USING btree ("organization_id","channel");