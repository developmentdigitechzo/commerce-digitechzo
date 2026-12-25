CREATE TABLE "tenant_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"limit_key" text NOT NULL,
	"limit_value" bigint NOT NULL,
	"warn_pct" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_limits_key" UNIQUE("tenant_id","limit_key"),
	CONSTRAINT "tenant_limits_value" CHECK ("tenant_limits"."limit_value" >= 0),
	CONSTRAINT "tenant_limits_warn" CHECK ("tenant_limits"."warn_pct" is null or ("tenant_limits"."warn_pct" between 1 and 100)),
	CONSTRAINT "tenant_limits_key_chk" CHECK ("tenant_limits"."limit_key" in ('products','staff_accounts','stores','events_monthly','orders_monthly'))
);
--> statement-breakpoint
ALTER TABLE "tenant_limits" ADD CONSTRAINT "tenant_limits_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;