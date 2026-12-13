ALTER TABLE "store_domains" DROP CONSTRAINT "store_domains_hostname_key";--> statement-breakpoint
ALTER TABLE "store_domains" ADD COLUMN "last_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_domains" ADD COLUMN "consecutive_failures" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "store_domains_verified_hostname_idx" ON "store_domains" USING btree ("hostname") WHERE "store_domains"."dns_status" = 'verified';--> statement-breakpoint
CREATE INDEX "store_domains_hostname_idx" ON "store_domains" USING btree ("hostname");--> statement-breakpoint
ALTER TABLE "store_domains" ADD CONSTRAINT "store_domains_store_hostname_key" UNIQUE("store_id","hostname");--> statement-breakpoint
ALTER TABLE "seo_meta" ADD CONSTRAINT "seo_meta_entity_type" CHECK ("seo_meta"."entity_type" in ('home', 'product', 'category', 'page', 'blog_post'));--> statement-breakpoint
ALTER TABLE "seo_meta" ADD CONSTRAINT "seo_meta_robots" CHECK ("seo_meta"."robots" in ('index', 'noindex'));--> statement-breakpoint
ALTER TABLE "seo_meta" ADD CONSTRAINT "seo_meta_og_title_len" CHECK (char_length("seo_meta"."og_title") <= 70);--> statement-breakpoint
ALTER TABLE "seo_meta" ADD CONSTRAINT "seo_meta_og_desc_len" CHECK (char_length("seo_meta"."og_description") <= 170);