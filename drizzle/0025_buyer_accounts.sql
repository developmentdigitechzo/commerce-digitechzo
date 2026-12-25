CREATE TABLE "buyer_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"customer_id" uuid,
	"email" text NOT NULL,
	"phone" text,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"email_verified_at" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"deletion_requested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buyer_accounts_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "buyer_accounts_store_email_key" UNIQUE("store_id","email"),
	CONSTRAINT "buyer_accounts_status_chk" CHECK ("buyer_accounts"."status" in ('active','deletion_requested')),
	CONSTRAINT "buyer_accounts_deletion_chk" CHECK (("buyer_accounts"."status" = 'deletion_requested') = ("buyer_accounts"."deletion_requested_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "buyer_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"recipient_name" text NOT NULL,
	"phone" text,
	"line1" text NOT NULL,
	"line2" text,
	"city" text NOT NULL,
	"state" text,
	"postal_code" text NOT NULL,
	"country" text NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buyer_addresses_country_chk" CHECK ("buyer_addresses"."country" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "buyer_cancel_requests" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "buyer_order_links" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buyer_order_links_source_chk" CHECK ("buyer_order_links"."source" in ('signed_in','verified_email'))
);
--> statement-breakpoint
CREATE TABLE "buyer_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "buyer_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" text NOT NULL,
	"email" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buyer_tokens_purpose_chk" CHECK ("buyer_tokens"."purpose" in ('password_reset','email_verify'))
);
--> statement-breakpoint
CREATE TABLE "product_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"rating" integer NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"display_name" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"moderated_by_user_id" uuid,
	"moderated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_reviews_tenant_store_id_key" UNIQUE("tenant_id","store_id","id"),
	CONSTRAINT "product_reviews_account_product_key" UNIQUE("account_id","product_id"),
	CONSTRAINT "product_reviews_rating_chk" CHECK ("product_reviews"."rating" between 1 and 5),
	CONSTRAINT "product_reviews_status_chk" CHECK ("product_reviews"."status" in ('pending','approved','hidden'))
);
--> statement-breakpoint
CREATE TABLE "wishlist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlist_items_account_product_key" UNIQUE("account_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "buyer_accounts" ADD CONSTRAINT "buyer_accounts_store_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_accounts" ADD CONSTRAINT "buyer_accounts_customer_fk" FOREIGN KEY ("tenant_id","store_id","customer_id") REFERENCES "public"."store_customers"("tenant_id","store_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_addresses" ADD CONSTRAINT "buyer_addresses_account_fk" FOREIGN KEY ("tenant_id","store_id","account_id") REFERENCES "public"."buyer_accounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_cancel_requests" ADD CONSTRAINT "buyer_cancel_requests_account_fk" FOREIGN KEY ("tenant_id","store_id","account_id") REFERENCES "public"."buyer_accounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_cancel_requests" ADD CONSTRAINT "buyer_cancel_requests_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_order_links" ADD CONSTRAINT "buyer_order_links_account_fk" FOREIGN KEY ("tenant_id","store_id","account_id") REFERENCES "public"."buyer_accounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_order_links" ADD CONSTRAINT "buyer_order_links_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_sessions" ADD CONSTRAINT "buyer_sessions_account_fk" FOREIGN KEY ("tenant_id","store_id","account_id") REFERENCES "public"."buyer_accounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "buyer_tokens" ADD CONSTRAINT "buyer_tokens_account_fk" FOREIGN KEY ("tenant_id","store_id","account_id") REFERENCES "public"."buyer_accounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_moderated_by_user_id_users_id_fk" FOREIGN KEY ("moderated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_account_fk" FOREIGN KEY ("tenant_id","store_id","account_id") REFERENCES "public"."buyer_accounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_product_fk" FOREIGN KEY ("tenant_id","store_id","product_id") REFERENCES "public"."products"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_order_fk" FOREIGN KEY ("tenant_id","store_id","order_id") REFERENCES "public"."orders"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_account_fk" FOREIGN KEY ("tenant_id","store_id","account_id") REFERENCES "public"."buyer_accounts"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_product_fk" FOREIGN KEY ("tenant_id","store_id","product_id") REFERENCES "public"."products"("tenant_id","store_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "buyer_accounts_customer_key" ON "buyer_accounts" USING btree ("store_id","customer_id") WHERE "buyer_accounts"."customer_id" is not null;--> statement-breakpoint
CREATE INDEX "buyer_addresses_account_idx" ON "buyer_addresses" USING btree ("tenant_id","store_id","account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "buyer_addresses_one_default" ON "buyer_addresses" USING btree ("account_id") WHERE "buyer_addresses"."is_default";--> statement-breakpoint
CREATE INDEX "buyer_cancel_requests_store_idx" ON "buyer_cancel_requests" USING btree ("tenant_id","store_id","created_at");--> statement-breakpoint
CREATE INDEX "buyer_order_links_account_idx" ON "buyer_order_links" USING btree ("tenant_id","store_id","account_id","created_at");--> statement-breakpoint
CREATE INDEX "buyer_sessions_account_idx" ON "buyer_sessions" USING btree ("tenant_id","store_id","account_id");--> statement-breakpoint
CREATE INDEX "buyer_sessions_expiry_idx" ON "buyer_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "buyer_tokens_hash_key" ON "buyer_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "buyer_tokens_account_idx" ON "buyer_tokens" USING btree ("tenant_id","store_id","account_id","purpose","created_at");--> statement-breakpoint
CREATE INDEX "product_reviews_product_idx" ON "product_reviews" USING btree ("tenant_id","store_id","product_id","status","created_at");--> statement-breakpoint
CREATE INDEX "product_reviews_store_status_idx" ON "product_reviews" USING btree ("tenant_id","store_id","status","created_at");--> statement-breakpoint
CREATE INDEX "wishlist_items_account_idx" ON "wishlist_items" USING btree ("tenant_id","store_id","account_id","created_at");