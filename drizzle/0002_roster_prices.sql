-- Only derived prices live here, so a table left by an earlier draft of this migration, or by restoring a backup from
-- before it, starts again empty.
DROP TABLE IF EXISTS "roster_prices";--> statement-breakpoint
CREATE TABLE "roster_prices" (
	"roster_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"updated_at" bigint NOT NULL,
	"catalogue_id" text NOT NULL,
	"input" text NOT NULL,
	"revision" text NOT NULL,
	"points" integer,
	"problem" text
);
--> statement-breakpoint
CREATE INDEX "roster_prices_user_id_idx" ON "roster_prices" USING btree ("user_id");