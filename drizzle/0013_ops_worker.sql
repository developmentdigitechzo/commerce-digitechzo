CREATE TABLE "test_outbox_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"channel" text NOT NULL,
	"recipient_masked" text NOT NULL,
	"template" text NOT NULL,
	"purpose" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "test_outbox_store_key" UNIQUE("tenant_id","store_id","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "worker_state" (
	"key" text PRIMARY KEY NOT NULL,
	"last_tick_started_at" timestamp with time zone,
	"last_tick_finished_at" timestamp with time zone,
	"last_tick_summary" jsonb,
	"last_reconcile_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit_buckets" (
	"key" text PRIMARY KEY NOT NULL,
	"tokens" double precision NOT NULL,
	"last_allowed" boolean NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"full_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "automation_runs" ADD COLUMN "waiting_reason" text;--> statement-breakpoint
ALTER TABLE "test_outbox_messages" ADD CONSTRAINT "test_outbox_messages_tenant_id_store_id_stores_tenant_id_id_fk" FOREIGN KEY ("tenant_id","store_id") REFERENCES "public"."stores"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rate_limit_buckets_full_at_idx" ON "rate_limit_buckets" USING btree ("full_at");--> statement-breakpoint
CREATE INDEX "events_store_name_occurred_idx" ON "events" USING btree ("tenant_id","store_id","event_name","occurred_at");