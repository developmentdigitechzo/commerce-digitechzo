CREATE TABLE "store_commerce_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"shipping_tax_reviewed_at" timestamp with time zone NOT NULL,
	"reviewed_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_commerce_reviews_store_key" UNIQUE("tenant_id","store_id")
);
--> statement-breakpoint
ALTER TABLE "store_commerce_reviews" ADD CONSTRAINT "store_commerce_reviews_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;