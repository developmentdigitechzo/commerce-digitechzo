CREATE TABLE "discount_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"discount_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"contact_email" text,
	"contact_phone" text,
	"amount_minor" integer NOT NULL,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_redemptions_order_key" UNIQUE("order_id"),
	CONSTRAINT "discount_redemptions_amount" CHECK ("discount_redemptions"."amount_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "discount_targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"discount_id" uuid NOT NULL,
	"product_id" uuid,
	"category_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_targets_one" CHECK (("discount_targets"."product_id" is null) <> ("discount_targets"."category_id" is null))
);
--> statement-breakpoint
CREATE TABLE "discounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"code" text NOT NULL,
	"type" text NOT NULL,
	"value" integer NOT NULL,
	"min_order_minor" integer DEFAULT 0 NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"usage_limit" integer,
	"per_customer_limit" integer,
	"applies_to" text DEFAULT 'all' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discounts_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "discounts_store_code_key" UNIQUE("store_id","code"),
	CONSTRAINT "discounts_type" CHECK ("discounts"."type" in ('percentage', 'fixed')),
	CONSTRAINT "discounts_applies_to" CHECK ("discounts"."applies_to" in ('all', 'products', 'categories')),
	CONSTRAINT "discounts_value" CHECK ("discounts"."value" > 0 and ("discounts"."type" <> 'percentage' or "discounts"."value" <= 10000)),
	CONSTRAINT "discounts_limits" CHECK ("discounts"."min_order_minor" >= 0 and ("discounts"."usage_limit" is null or "discounts"."usage_limit" > 0) and ("discounts"."per_customer_limit" is null or "discounts"."per_customer_limit" > 0) and "discounts"."used_count" >= 0 and ("discounts"."usage_limit" is null or "discounts"."used_count" <= "discounts"."usage_limit")),
	CONSTRAINT "discounts_window" CHECK ("discounts"."starts_at" is null or "discounts"."ends_at" is null or "discounts"."ends_at" > "discounts"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "order_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"body" text NOT NULL,
	"author_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_return_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"return_id" uuid NOT NULL,
	"order_item_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"restock_action" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_return_items_return_item_key" UNIQUE("return_id","order_item_id"),
	CONSTRAINT "order_return_items_quantity" CHECK ("order_return_items"."quantity" > 0),
	CONSTRAINT "order_return_items_restock" CHECK ("order_return_items"."restock_action" is null or "order_return_items"."restock_action" in ('restock', 'write_off'))
);
--> statement-breakpoint
CREATE TABLE "order_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"resolution" text NOT NULL,
	"reason" text NOT NULL,
	"merchant_note" text,
	"requested_by" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"refund_minor" integer DEFAULT 0 NOT NULL,
	"decided_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_returns_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "order_returns_store_idempotency_key" UNIQUE("store_id","idempotency_key"),
	CONSTRAINT "order_returns_status" CHECK ("order_returns"."status" in ('requested', 'approved', 'rejected', 'received', 'refunded', 'exchanged')),
	CONSTRAINT "order_returns_resolution" CHECK ("order_returns"."resolution" in ('refund', 'exchange')),
	CONSTRAINT "order_returns_refund" CHECK ("order_returns"."refund_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_tax_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"order_item_id" uuid,
	"label" text NOT NULL,
	"rate_ppm" integer NOT NULL,
	"base_minor" integer NOT NULL,
	"amount_minor" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_tax_lines_amounts" CHECK ("order_tax_lines"."rate_ppm" between 0 and 1000000 and "order_tax_lines"."base_minor" >= 0 and "order_tax_lines"."amount_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"return_id" uuid,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'recorded' NOT NULL,
	"note" text,
	"idempotency_key" text NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_store_idempotency_key" UNIQUE("store_id","idempotency_key"),
	CONSTRAINT "refunds_amount" CHECK ("refunds"."amount_minor" > 0),
	CONSTRAINT "refunds_status" CHECK ("refunds"."status" in ('recorded', 'sent'))
);
--> statement-breakpoint
CREATE TABLE "shipping_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"zone_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"price_minor" integer DEFAULT 0 NOT NULL,
	"free_over_minor" integer,
	"weight_tiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cod_fee_minor" integer DEFAULT 0 NOT NULL,
	"eta_text" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipping_rates_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "shipping_rates_type" CHECK ("shipping_rates"."type" in ('flat', 'weight')),
	CONSTRAINT "shipping_rates_amounts" CHECK ("shipping_rates"."price_minor" >= 0 and "shipping_rates"."cod_fee_minor" >= 0 and ("shipping_rates"."free_over_minor" is null or "shipping_rates"."free_over_minor" > 0))
);
--> statement-breakpoint
CREATE TABLE "shipping_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"name" text NOT NULL,
	"countries" jsonb NOT NULL,
	"states" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"postal_prefixes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipping_zones_tenant_store_id_key" UNIQUE("tenant_id","store_id","id")
);
--> statement-breakpoint
CREATE TABLE "tax_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"country" text NOT NULL,
	"region" text DEFAULT '' NOT NULL,
	"label" text NOT NULL,
	"rate_bp" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rates_store_region_key" UNIQUE("store_id","country","region"),
	CONSTRAINT "tax_rates_rate" CHECK ("tax_rates"."rate_bp" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_total_matches";
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "hsn_code" text;
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "tax_rate_bp" integer;
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "hsn_code" text;
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "tax_rate_bp" integer;
--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "weight_grams" integer;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "discount_minor" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "tax_minor" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "tax_rate_bp" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "hsn_code" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_minor" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "discount_code" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "cod_fee_minor" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_method" jsonb;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "refunded_minor" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "invoice_number" integer;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "invoiced_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "invoice_seller" jsonb;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "carrier" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "tracking_number" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "tracking_url" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "source" text DEFAULT 'storefront' NOT NULL;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "created_by_user_id" text;
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "tax_mode" text DEFAULT 'simple' NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "origin_state" text;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "shipping_taxable" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "seller_legal_name" text;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "seller_address" text;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "seller_tax_id" text;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "seller_tax_id_label" text;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "return_window_days" integer;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "next_invoice_number" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "pickup_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "pickup_instructions" text;
--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tenant_store_id_key" UNIQUE("tenant_id","store_id","id");
--> statement-breakpoint
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_discount_fk" FOREIGN KEY ("tenant_id","store_id","discount_id") REFERENCES "public"."discounts"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discount_redemptions" ADD CONSTRAINT "discount_redemptions_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discount_targets" ADD CONSTRAINT "discount_targets_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discount_targets" ADD CONSTRAINT "discount_targets_discount_fk" FOREIGN KEY ("tenant_id","store_id","discount_id") REFERENCES "public"."discounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discount_targets" ADD CONSTRAINT "discount_targets_product_fk" FOREIGN KEY ("tenant_id","store_id","product_id") REFERENCES "public"."products"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discount_targets" ADD CONSTRAINT "discount_targets_category_fk" FOREIGN KEY ("tenant_id","store_id","category_id") REFERENCES "public"."categories"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_notes" ADD CONSTRAINT "order_notes_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_notes" ADD CONSTRAINT "order_notes_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_return_items" ADD CONSTRAINT "order_return_items_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_return_items" ADD CONSTRAINT "order_return_items_return_fk" FOREIGN KEY ("tenant_id","store_id","return_id") REFERENCES "public"."order_returns"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_return_items" ADD CONSTRAINT "order_return_items_item_fk" FOREIGN KEY ("tenant_id","store_id","order_item_id") REFERENCES "public"."order_items"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_returns" ADD CONSTRAINT "order_returns_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_returns" ADD CONSTRAINT "order_returns_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_tax_lines" ADD CONSTRAINT "order_tax_lines_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_tax_lines" ADD CONSTRAINT "order_tax_lines_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "order_tax_lines" ADD CONSTRAINT "order_tax_lines_item_fk" FOREIGN KEY ("tenant_id","store_id","order_item_id") REFERENCES "public"."order_items"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_return_fk" FOREIGN KEY ("tenant_id","store_id","return_id") REFERENCES "public"."order_returns"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_zone_fk" FOREIGN KEY ("tenant_id","store_id","zone_id") REFERENCES "public"."shipping_zones"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shipping_zones" ADD CONSTRAINT "shipping_zones_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "discount_redemptions_discount_idx" ON "discount_redemptions" USING btree ("tenant_id","store_id","discount_id","created_at");
--> statement-breakpoint
CREATE INDEX "discount_targets_discount_idx" ON "discount_targets" USING btree ("tenant_id","store_id","discount_id");
--> statement-breakpoint
CREATE INDEX "order_notes_order_idx" ON "order_notes" USING btree ("tenant_id","store_id","order_id","created_at");
--> statement-breakpoint
CREATE INDEX "order_return_items_return_idx" ON "order_return_items" USING btree ("tenant_id","store_id","return_id");
--> statement-breakpoint
CREATE INDEX "order_returns_order_idx" ON "order_returns" USING btree ("tenant_id","store_id","order_id");
--> statement-breakpoint
CREATE INDEX "order_returns_store_status_idx" ON "order_returns" USING btree ("tenant_id","store_id","status","created_at");
--> statement-breakpoint
CREATE INDEX "order_tax_lines_order_idx" ON "order_tax_lines" USING btree ("tenant_id","store_id","order_id");
--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("tenant_id","store_id","order_id");
--> statement-breakpoint
CREATE INDEX "shipping_rates_zone_idx" ON "shipping_rates" USING btree ("tenant_id","store_id","zone_id");
--> statement-breakpoint
CREATE INDEX "shipping_zones_store_idx" ON "shipping_zones" USING btree ("tenant_id","store_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "orders_store_invoice_key" ON "orders" USING btree ("store_id","invoice_number") WHERE "orders"."invoice_number" is not null;
--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_tax_rate" CHECK ("categories"."tax_rate_bp" is null or "categories"."tax_rate_bp" between 0 and 10000);
--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_tax_rate" CHECK ("products"."tax_rate_bp" is null or "products"."tax_rate_bp" between 0 and 10000);
--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_weight_positive" CHECK ("variants"."weight_grams" is null or "variants"."weight_grams" between 1 and 1000000);
--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_discount" CHECK ("order_items"."discount_minor" between 0 and "order_items"."line_total_minor" and "order_items"."tax_minor" >= 0);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_extra_amounts" CHECK ("orders"."discount_minor" between 0 and "orders"."subtotal_minor" and "orders"."cod_fee_minor" between 0 and "orders"."shipping_minor" and "orders"."refunded_minor" between 0 and "orders"."total_minor");
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_source" CHECK ("orders"."source" in ('storefront', 'manual'));
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_total_matches" CHECK ("orders"."total_minor"::bigint = "orders"."subtotal_minor"::bigint - "orders"."discount_minor"::bigint + "orders"."shipping_minor"::bigint + (case when "orders"."tax_inclusive" then 0 else "orders"."tax_minor"::bigint end));
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD CONSTRAINT "store_commerce_settings_tax_mode" CHECK ("store_commerce_settings"."tax_mode" in ('simple', 'gst_india'));
--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD CONSTRAINT "store_commerce_settings_return_window" CHECK ("store_commerce_settings"."return_window_days" is null or "store_commerce_settings"."return_window_days" between 1 and 365);
--> statement-breakpoint
UPDATE "orders" SET "refunded_minor" = "total_minor" WHERE "payment_status" = 'refunded';
