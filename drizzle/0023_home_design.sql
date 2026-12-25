CREATE TABLE "store_home_designs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"pack_id" text NOT NULL,
	"draft" jsonb NOT NULL,
	"draft_updated_by" uuid,
	"draft_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_home_designs_store_key" UNIQUE("store_id")
);
--> statement-breakpoint
CREATE TABLE "store_home_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"pack_id" text NOT NULL,
	"pack_version" integer NOT NULL,
	"config" jsonb NOT NULL,
	"action" text NOT NULL,
	"restored_from" integer,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_home_versions_store_version_key" UNIQUE("store_id","version"),
	CONSTRAINT "store_home_versions_version_positive" CHECK ("store_home_versions"."version" >= 1),
	CONSTRAINT "store_home_versions_action" CHECK ("store_home_versions"."action" in ('publish','rollback'))
);
--> statement-breakpoint
ALTER TABLE "store_home_designs" ADD CONSTRAINT "store_home_designs_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_home_versions" ADD CONSTRAINT "store_home_versions_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_home_versions_store_idx" ON "store_home_versions" USING btree ("tenant_id","store_id","version");