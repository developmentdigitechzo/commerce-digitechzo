ALTER TYPE "public"."stock_reason" ADD VALUE 'stock_audit';--> statement-breakpoint
ALTER TYPE "public"."payment_method" ADD VALUE 'counter';--> statement-breakpoint
CREATE TABLE "counter_sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"bill_key" text NOT NULL,
	"tender" text NOT NULL,
	"tendered_minor" integer NOT NULL,
	"change_minor" integer DEFAULT 0 NOT NULL,
	"business_date" text NOT NULL,
	"sold_by_user_id" text NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" text,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "counter_sales_order_key" UNIQUE("store_id","order_id"),
	CONSTRAINT "counter_sales_bill_key" UNIQUE("store_id","bill_key"),
	CONSTRAINT "counter_sales_tender" CHECK ("counter_sales"."tender" in ('cash', 'card', 'upi')),
	CONSTRAINT "counter_sales_amounts" CHECK ("counter_sales"."tendered_minor" >= 0 and "counter_sales"."change_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "day_closings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"business_date" text NOT NULL,
	"status" text DEFAULT 'closed' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"summary" jsonb NOT NULL,
	"expected_cash_minor" integer NOT NULL,
	"counted_cash_minor" integer NOT NULL,
	"variance_minor" integer NOT NULL,
	"note" text,
	"closed_by_user_id" text NOT NULL,
	"closed_at" timestamp with time zone NOT NULL,
	"reopened_by_user_id" text,
	"reopened_at" timestamp with time zone,
	"reopen_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "day_closings_store_date_key" UNIQUE("store_id","business_date"),
	CONSTRAINT "day_closings_status" CHECK ("day_closings"."status" in ('closed', 'reopened')),
	CONSTRAINT "day_closings_date" CHECK ("day_closings"."business_date" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
	CONSTRAINT "day_closings_counted" CHECK ("day_closings"."counted_cash_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_audit_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"audit_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"label" text NOT NULL,
	"system_qty" integer NOT NULL,
	"counted_qty" integer,
	"applied_delta" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_audit_lines_audit_variant_key" UNIQUE("audit_id","variant_id"),
	CONSTRAINT "stock_audit_lines_qty" CHECK ("stock_audit_lines"."system_qty" >= -1000000 and ("stock_audit_lines"."counted_qty" is null or "stock_audit_lines"."counted_qty" between 0 and 1000000))
);
--> statement-breakpoint
CREATE TABLE "stock_audits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"started_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"applied_by_user_id" text,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_audits_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "stock_audits_status" CHECK ("stock_audits"."status" in ('draft', 'counting', 'reviewed', 'applied', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_source";--> statement-breakpoint
ALTER TABLE "counter_sales" ADD CONSTRAINT "counter_sales_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "counter_sales" ADD CONSTRAINT "counter_sales_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_closings" ADD CONSTRAINT "day_closings_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audit_lines" ADD CONSTRAINT "stock_audit_lines_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audit_lines" ADD CONSTRAINT "stock_audit_lines_audit_fk" FOREIGN KEY ("tenant_id","store_id","audit_id") REFERENCES "public"."stock_audits"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audit_lines" ADD CONSTRAINT "stock_audit_lines_variant_fk" FOREIGN KEY ("tenant_id","store_id","variant_id") REFERENCES "public"."variants"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_audits" ADD CONSTRAINT "stock_audits_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "counter_sales_day_idx" ON "counter_sales" USING btree ("tenant_id","store_id","business_date");--> statement-breakpoint
CREATE INDEX "stock_audit_lines_audit_idx" ON "stock_audit_lines" USING btree ("tenant_id","store_id","audit_id");--> statement-breakpoint
CREATE INDEX "stock_audits_store_idx" ON "stock_audits" USING btree ("tenant_id","store_id","created_at");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_source" CHECK ("orders"."source" in ('storefront', 'manual', 'counter'));