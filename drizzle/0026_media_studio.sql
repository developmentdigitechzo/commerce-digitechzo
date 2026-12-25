CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"is_protected" boolean DEFAULT false NOT NULL,
	"source_asset_id" uuid,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" bigint NOT NULL,
	"content_hash" text NOT NULL,
	"provenance" jsonb NOT NULL,
	"kept_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "media_assets_kind_chk" CHECK ("media_assets"."kind" in ('original','enhanced','ai_generated')),
	CONSTRAINT "media_assets_size_chk" CHECK ("media_assets"."width" > 0 and "media_assets"."height" > 0 and "media_assets"."bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "media_blobs" (
	"storage_key" text PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_renditions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"label" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"format" text DEFAULT 'webp' NOT NULL,
	"storage" text NOT NULL,
	"storage_key" text NOT NULL,
	"etag" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_renditions_asset_label_key" UNIQUE("asset_id","label"),
	CONSTRAINT "media_renditions_storage_key" UNIQUE("storage_key"),
	CONSTRAINT "media_renditions_label_chk" CHECK ("media_renditions"."label" in (1600, 800, 320))
);
--> statement-breakpoint
CREATE TABLE "product_extras" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"features" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"size_guide" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_extras_product_key" UNIQUE("product_id")
);
--> statement-breakpoint
CREATE TABLE "product_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"variant_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"alt_text" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_media_product_asset_key" UNIQUE("product_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "product_studio_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"product_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_studio_drafts_status_chk" CHECK ("product_studio_drafts"."status" in ('open','completed','discarded'))
);
--> statement-breakpoint
CREATE TABLE "store_ai_features" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"feature_key" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"daily_cap" integer DEFAULT 50 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_ai_features_key" UNIQUE("store_id","feature_key"),
	CONSTRAINT "store_ai_features_cap_chk" CHECK ("store_ai_features"."daily_cap" between 1 and 10000)
);
--> statement-breakpoint
CREATE TABLE "studio_job_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"direction" text NOT NULL,
	"direction_label" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"error_category" text,
	"result_asset_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "studio_job_items_job_direction_key" UNIQUE("job_id","direction"),
	CONSTRAINT "studio_job_items_status_chk" CHECK ("studio_job_items"."status" in ('queued','in_progress','completed','failed'))
);
--> statement-breakpoint
CREATE TABLE "studio_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"source_asset_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attention_reason" text,
	"idempotency_key" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "studio_jobs_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "studio_jobs_idem_key" UNIQUE("store_id","idempotency_key"),
	CONSTRAINT "studio_jobs_status_chk" CHECK ("studio_jobs"."status" in ('queued','in_progress','completed','partially_completed','failed','needs_attention'))
);
--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_source_fk" FOREIGN KEY ("tenant_id","store_id","source_asset_id") REFERENCES "public"."media_assets"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_blobs" ADD CONSTRAINT "media_blobs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_renditions" ADD CONSTRAINT "media_renditions_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_renditions" ADD CONSTRAINT "media_renditions_asset_fk" FOREIGN KEY ("tenant_id","store_id","asset_id") REFERENCES "public"."media_assets"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_extras" ADD CONSTRAINT "product_extras_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_extras" ADD CONSTRAINT "product_extras_product_fk" FOREIGN KEY ("tenant_id","store_id","product_id") REFERENCES "public"."products"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_product_fk" FOREIGN KEY ("tenant_id","store_id","product_id") REFERENCES "public"."products"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_asset_fk" FOREIGN KEY ("tenant_id","store_id","asset_id") REFERENCES "public"."media_assets"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_variant_fk" FOREIGN KEY ("tenant_id","store_id","variant_id") REFERENCES "public"."variants"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_studio_drafts" ADD CONSTRAINT "product_studio_drafts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_studio_drafts" ADD CONSTRAINT "product_studio_drafts_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_ai_features" ADD CONSTRAINT "store_ai_features_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_ai_features" ADD CONSTRAINT "store_ai_features_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_job_items" ADD CONSTRAINT "studio_job_items_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_job_items" ADD CONSTRAINT "studio_job_items_job_fk" FOREIGN KEY ("tenant_id","store_id","job_id") REFERENCES "public"."studio_jobs"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_job_items" ADD CONSTRAINT "studio_job_items_asset_fk" FOREIGN KEY ("tenant_id","store_id","result_asset_id") REFERENCES "public"."media_assets"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_jobs" ADD CONSTRAINT "studio_jobs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_jobs" ADD CONSTRAINT "studio_jobs_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_jobs" ADD CONSTRAINT "studio_jobs_source_fk" FOREIGN KEY ("tenant_id","store_id","source_asset_id") REFERENCES "public"."media_assets"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_assets_store_idx" ON "media_assets" USING btree ("tenant_id","store_id","created_at");--> statement-breakpoint
CREATE INDEX "media_assets_source_idx" ON "media_assets" USING btree ("tenant_id","store_id","source_asset_id");--> statement-breakpoint
CREATE INDEX "media_blobs_tenant_idx" ON "media_blobs" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_media_one_primary" ON "product_media" USING btree ("product_id") WHERE "product_media"."is_primary";--> statement-breakpoint
CREATE INDEX "product_media_product_idx" ON "product_media" USING btree ("tenant_id","store_id","product_id","position");--> statement-breakpoint
CREATE INDEX "product_studio_drafts_store_idx" ON "product_studio_drafts" USING btree ("tenant_id","store_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "studio_jobs_status_idx" ON "studio_jobs" USING btree ("status","updated_at");