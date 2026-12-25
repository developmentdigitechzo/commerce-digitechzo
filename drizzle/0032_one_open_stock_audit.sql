-- Older versions could leave two open audits in one store. Keep the furthest along (then the newest); cancel the rest.
UPDATE "stock_audits" SET "status" = 'cancelled', "cancelled_at" = now() WHERE "id" IN (
  SELECT "id" FROM (
    SELECT "id", row_number() OVER (
      PARTITION BY "store_id"
      ORDER BY CASE "status" WHEN 'reviewed' THEN 0 WHEN 'counting' THEN 1 ELSE 2 END, "created_at" DESC, "id"
    ) AS "rank" FROM "stock_audits" WHERE "status" IN ('draft', 'counting', 'reviewed')
  ) "open_audits" WHERE "rank" > 1
);--> statement-breakpoint
CREATE UNIQUE INDEX "stock_audits_one_open_key" ON "stock_audits" USING btree ("store_id") WHERE "stock_audits"."status" in ('draft', 'counting', 'reviewed');