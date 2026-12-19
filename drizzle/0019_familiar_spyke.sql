CREATE TABLE "connector_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text DEFAULT '' NOT NULL,
	"parent_external_id" text,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connector_categories_external_key" UNIQUE("tenant_id","store_id","provider","external_id")
);
--> statement-breakpoint
CREATE TABLE "connector_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"integration_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"site_url" text NOT NULL,
	"currency" text,
	"last_test_at" timestamp with time zone,
	"last_test_ok" boolean,
	"last_test_reason" text,
	"last_test_message" text,
	"webhook_secret_issued_at" timestamp with time zone,
	"last_webhook_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connector_connections_store_key" UNIQUE("tenant_id","store_id")
);
--> statement-breakpoint
CREATE TABLE "connector_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"number" text NOT NULL,
	"status" text NOT NULL,
	"currency" text,
	"total" text,
	"item_count" integer DEFAULT 0 NOT NULL,
	"customer_external_id" text,
	"external_created_at" timestamp with time zone,
	"external_modified_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connector_orders_external_key" UNIQUE("tenant_id","store_id","provider","external_id")
);
--> statement-breakpoint
CREATE TABLE "connector_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"parent_external_id" text,
	"name" text NOT NULL,
	"product_type" text NOT NULL,
	"status" text NOT NULL,
	"sku" text DEFAULT '' NOT NULL,
	"price" text,
	"regular_price" text,
	"stock_status" text,
	"stock_quantity" integer,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"permalink" text,
	"external_modified_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connector_products_external_key" UNIQUE("tenant_id","store_id","provider","kind","external_id")
);
--> statement-breakpoint
CREATE TABLE "connector_webhook_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"delivery_id" text,
	"topic" text NOT NULL,
	"body_sha256" text NOT NULL,
	"outcome" text NOT NULL,
	"detail" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connector_webhook_deliveries_body_key" UNIQUE("tenant_id","store_id","topic","body_sha256")
);
--> statement-breakpoint
CREATE TABLE "integration_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"integration_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"ciphertext" text NOT NULL,
	"hint" text DEFAULT '' NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_credentials_store_kind_key" UNIQUE("tenant_id","store_id","kind")
);
--> statement-breakpoint
ALTER TABLE "connector_categories" ADD CONSTRAINT "connector_categories_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_connections" ADD CONSTRAINT "connector_connections_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_connections" ADD CONSTRAINT "connector_connections_integration_fk" FOREIGN KEY ("tenant_id","store_id","integration_id") REFERENCES "public"."integrations"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_orders" ADD CONSTRAINT "connector_orders_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_products" ADD CONSTRAINT "connector_products_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_webhook_deliveries" ADD CONSTRAINT "connector_webhook_deliveries_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_credentials" ADD CONSTRAINT "integration_credentials_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_credentials" ADD CONSTRAINT "integration_credentials_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_credentials" ADD CONSTRAINT "integration_credentials_integration_fk" FOREIGN KEY ("tenant_id","store_id","integration_id") REFERENCES "public"."integrations"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connector_orders_list_idx" ON "connector_orders" USING btree ("tenant_id","store_id","external_created_at");--> statement-breakpoint
CREATE INDEX "connector_products_list_idx" ON "connector_products" USING btree ("tenant_id","store_id","kind","synced_at");--> statement-breakpoint
CREATE UNIQUE INDEX "connector_webhook_deliveries_delivery_idx" ON "connector_webhook_deliveries" USING btree ("tenant_id","store_id","delivery_id") WHERE "connector_webhook_deliveries"."delivery_id" is not null;--> statement-breakpoint
CREATE INDEX "connector_webhook_deliveries_recent_idx" ON "connector_webhook_deliveries" USING btree ("tenant_id","store_id","received_at");