CREATE TABLE "store_capabilities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"capability_key" text NOT NULL,
	"enabled" boolean NOT NULL,
	"source" text DEFAULT 'template' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_capabilities_store_key" UNIQUE("store_id","capability_key"),
	CONSTRAINT "store_capabilities_source" CHECK ("store_capabilities"."source" in ('template','merchant'))
);
--> statement-breakpoint
CREATE TABLE "store_config_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"template_id" text NOT NULL,
	"template_version" integer NOT NULL,
	"source" text NOT NULL,
	"mode" text NOT NULL,
	"rolled_back_to" integer,
	"applied_by" uuid,
	"snapshot" jsonb NOT NULL,
	"diff" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_config_versions_store_version_key" UNIQUE("store_id","version"),
	CONSTRAINT "store_config_versions_version_positive" CHECK ("store_config_versions"."version" >= 1),
	CONSTRAINT "store_config_versions_source" CHECK ("store_config_versions"."source" in ('provision','apply','rollback'))
);
--> statement-breakpoint
ALTER TABLE "store_capabilities" ADD CONSTRAINT "store_capabilities_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_config_versions" ADD CONSTRAINT "store_config_versions_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_config_versions_store_idx" ON "store_config_versions" USING btree ("tenant_id","store_id","version");