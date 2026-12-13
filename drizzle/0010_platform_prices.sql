CREATE TYPE "public"."price_status" AS ENUM('draft', 'approved', 'retired');--> statement-breakpoint
CREATE TABLE "platform_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_key" text NOT NULL,
	"plan_name" text NOT NULL,
	"billing_period" text DEFAULT 'month' NOT NULL,
	"currency" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"status" "price_status" DEFAULT 'draft' NOT NULL,
	"effective_from" timestamp with time zone,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_prices_plan_period_currency_key" UNIQUE("plan_key","billing_period","currency"),
	CONSTRAINT "platform_prices_amount_ck" CHECK ("platform_prices"."amount_minor" >= 0),
	CONSTRAINT "platform_prices_period_ck" CHECK ("platform_prices"."billing_period" in ('month','year')),
	CONSTRAINT "platform_prices_currency_ck" CHECK ("platform_prices"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE INDEX "platform_prices_status_idx" ON "platform_prices" USING btree ("status","currency");