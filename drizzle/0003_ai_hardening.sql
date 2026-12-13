ALTER TABLE "ai_usage" DROP CONSTRAINT "ai_usage_tenant_id_store_id_stores_tenant_id_id_fk";
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "reserved_until" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "ai_usage_reserved_idx" ON "ai_usage" USING btree ("status","reserved_until");--> statement-breakpoint
ALTER TABLE "ai_tenant_limits" ADD CONSTRAINT "ai_limits_overage_policy_chk" CHECK ("ai_tenant_limits"."overage_policy" in ('block','allow'));--> statement-breakpoint
ALTER TABLE "ai_tenant_limits" ADD CONSTRAINT "ai_limits_cap_chk" CHECK ("ai_tenant_limits"."monthly_unit_cap" is null or "ai_tenant_limits"."monthly_unit_cap" >= 0);