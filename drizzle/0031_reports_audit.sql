CREATE TABLE "tenant_limit_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"admin_id" uuid NOT NULL,
	"limit_key" text NOT NULL,
	"old_value" bigint,
	"new_value" bigint,
	"old_warn_pct" integer,
	"new_warn_pct" integer,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_limit_changes_reason" CHECK (char_length("tenant_limit_changes"."reason") between 1 and 500)
);
--> statement-breakpoint
CREATE INDEX "tenant_limit_changes_tenant_idx" ON "tenant_limit_changes" USING btree ("tenant_id","created_at");