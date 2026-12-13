CREATE TYPE "public"."ai_request_status" AS ENUM('reserved', 'succeeded', 'failed', 'timed_out', 'rejected');--> statement-breakpoint
CREATE TABLE "ai_pricing" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"input_micros_per_mtok" bigint NOT NULL,
	"output_micros_per_mtok" bigint NOT NULL,
	"currency" text NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"verification_note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_pricing_version_key" UNIQUE("provider","model","effective_from")
);
--> statement-breakpoint
CREATE TABLE "ai_tenant_limits" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"monthly_unit_cap" bigint,
	"overage_policy" text DEFAULT 'block' NOT NULL,
	"alert_threshold_pct" integer DEFAULT 80 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid,
	"user_id" uuid,
	"request_id" text NOT NULL,
	"feature_key" text NOT NULL,
	"task_type" text NOT NULL,
	"provider" text,
	"model" text,
	"operation" text DEFAULT 'text_generation' NOT NULL,
	"status" "ai_request_status" NOT NULL,
	"error_category" text,
	"input_units" integer DEFAULT 0 NOT NULL,
	"output_units" integer DEFAULT 0 NOT NULL,
	"reserved_units" integer DEFAULT 0 NOT NULL,
	"cost_estimate_micros" bigint,
	"cost_actual_micros" bigint,
	"currency" text,
	"pricing_id" uuid,
	"fallback_from" text,
	"fallback_to" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"trace_id" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "ai_usage_tenant_request_key" UNIQUE("tenant_id","request_id")
);
--> statement-breakpoint
ALTER TABLE "ai_tenant_limits" ADD CONSTRAINT "ai_tenant_limits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_pricing_id_ai_pricing_id_fk" FOREIGN KEY ("pricing_id") REFERENCES "public"."ai_pricing"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_tenant_id_store_id_stores_tenant_id_id_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_tenant_time_idx" ON "ai_usage" USING btree ("tenant_id","requested_at");