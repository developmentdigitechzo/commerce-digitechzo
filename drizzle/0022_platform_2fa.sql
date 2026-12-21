CREATE TABLE "platform_admin_challenges" (
	"id" text PRIMARY KEY NOT NULL,
	"admin_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"secret_enc" text,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_admin_challenges_kind_chk" CHECK ("platform_admin_challenges"."kind" in ('verify','enrol','enrolled'))
);
--> statement-breakpoint
CREATE TABLE "platform_admin_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_admins" ADD COLUMN "totp_secret_enc" text;--> statement-breakpoint
ALTER TABLE "platform_admins" ADD COLUMN "totp_enabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_admins" ADD COLUMN "totp_last_step" bigint;--> statement-breakpoint
ALTER TABLE "platform_admin_challenges" ADD CONSTRAINT "platform_admin_challenges_admin_id_platform_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."platform_admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_admin_recovery_codes" ADD CONSTRAINT "platform_admin_recovery_codes_admin_id_platform_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."platform_admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_admin_challenges_admin_idx" ON "platform_admin_challenges" USING btree ("admin_id");--> statement-breakpoint
CREATE INDEX "platform_admin_challenges_expires_idx" ON "platform_admin_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_admin_recovery_codes_admin_hash_uq" ON "platform_admin_recovery_codes" USING btree ("admin_id","code_hash");