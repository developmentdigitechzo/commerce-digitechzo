ALTER TABLE "api_keys" DROP CONSTRAINT "api_keys_tenant_id_integration_id_integrations_tenant_id_id_fk";
--> statement-breakpoint
DROP INDEX "integrations_store_idx";--> statement-breakpoint
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_tenant_store_id_key" UNIQUE("tenant_id","store_id","id");--> statement-breakpoint
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_tenant_store_key" UNIQUE("tenant_id","store_id");--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_tenant_id_store_id_integration_id_integrations_tenant_id_store_id_id_fk" FOREIGN KEY ("tenant_id","store_id","integration_id") REFERENCES "public"."integrations"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operations" ADD CONSTRAINT "operations_tenant_id_store_id_stores_tenant_id_id_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_one_active_per_integration" ON "api_keys" USING btree ("integration_id") WHERE "api_keys"."revoked_at" is null;
