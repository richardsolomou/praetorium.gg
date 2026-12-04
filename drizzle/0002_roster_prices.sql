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
ALTER TABLE "roster_prices" ADD CONSTRAINT "roster_prices_roster_id_rosters_id_fk" FOREIGN KEY ("roster_id") REFERENCES "public"."rosters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "roster_prices_user_id_idx" ON "roster_prices" USING btree ("user_id");