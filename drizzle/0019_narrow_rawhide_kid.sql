ALTER TABLE "stock_movements" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "access_token_hash" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "attention_reason" text;--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD COLUMN "unpaid_order_expiry_minutes" integer;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_store_idem_key" ON "stock_movements" USING btree ("store_id","idempotency_key") WHERE "stock_movements"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_store_access_token_key" ON "orders" USING btree ("store_id","access_token_hash") WHERE "orders"."access_token_hash" is not null;--> statement-breakpoint
CREATE INDEX "orders_unpaid_expiry_idx" ON "orders" USING btree ("placed_at") WHERE "orders"."status" = 'placed' and "orders"."payment_status" = 'awaiting_payment';--> statement-breakpoint
ALTER TABLE "store_commerce_settings" ADD CONSTRAINT "store_commerce_settings_expiry" CHECK ("store_commerce_settings"."unpaid_order_expiry_minutes" is null or "store_commerce_settings"."unpaid_order_expiry_minutes" between 5 and 10080);