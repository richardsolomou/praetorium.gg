CREATE TABLE IF NOT EXISTS "roster_prices" (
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
CREATE INDEX IF NOT EXISTS "roster_prices_user_id_idx" ON "roster_prices" USING btree ("user_id");