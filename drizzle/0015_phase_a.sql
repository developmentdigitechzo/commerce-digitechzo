CREATE TABLE "store_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"hostname" text NOT NULL,
	"kind" text DEFAULT 'custom' NOT NULL,
	"verification_token" text NOT NULL,
	"dns_status" text DEFAULT 'not_checked' NOT NULL,
	"ssl_status" text DEFAULT 'not_started' NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_domains_hostname_key" UNIQUE("hostname")
);
--> statement-breakpoint
CREATE TABLE "seo_meta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"meta_title" text DEFAULT '' NOT NULL,
	"meta_description" text DEFAULT '' NOT NULL,
	"canonical_url" text,
	"robots" text DEFAULT 'index' NOT NULL,
	"og_title" text DEFAULT '' NOT NULL,
	"og_description" text DEFAULT '' NOT NULL,
	"og_image_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seo_meta_entity_key" UNIQUE NULLS NOT DISTINCT("store_id","entity_type","entity_id"),
	CONSTRAINT "seo_meta_title_len" CHECK (char_length("seo_meta"."meta_title") <= 70),
	CONSTRAINT "seo_meta_desc_len" CHECK (char_length("seo_meta"."meta_description") <= 170),
	CONSTRAINT "seo_meta_home_no_id" CHECK (("seo_meta"."entity_type" = 'home') = ("seo_meta"."entity_id" is null))
);
--> statement-breakpoint
CREATE TABLE "store_redirects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"from_path" text NOT NULL,
	"to_path" text NOT NULL,
	"status" integer DEFAULT 301 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_redirects_from_key" UNIQUE("store_id","from_path"),
	CONSTRAINT "store_redirects_status" CHECK ("store_redirects"."status" in (301, 302))
);
--> statement-breakpoint
ALTER TABLE "store_domains" ADD CONSTRAINT "store_domains_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seo_meta" ADD CONSTRAINT "seo_meta_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_redirects" ADD CONSTRAINT "store_redirects_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_domains_store_idx" ON "store_domains" USING btree ("tenant_id","store_id");--> statement-breakpoint
CREATE UNIQUE INDEX "store_domains_one_primary_idx" ON "store_domains" USING btree ("store_id") WHERE "store_domains"."is_primary";--> statement-breakpoint
CREATE INDEX "seo_meta_store_idx" ON "seo_meta" USING btree ("tenant_id","store_id");--> statement-breakpoint
CREATE INDEX "store_redirects_store_idx" ON "store_redirects" USING btree ("tenant_id","store_id");