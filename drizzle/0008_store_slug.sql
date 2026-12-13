ALTER TABLE "stores" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_slug_key" UNIQUE("slug");