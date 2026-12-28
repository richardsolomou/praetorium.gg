CREATE TABLE "roster_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"roster_id" text NOT NULL,
	"user_id" text NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"content" text NOT NULL,
	"session_id" text,
	"started_at" bigint NOT NULL,
	"ended_at" bigint NOT NULL,
	"name" text,
	"closed" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "roster_revisions" ADD CONSTRAINT "roster_revisions_roster_id_rosters_id_fk" FOREIGN KEY ("roster_id") REFERENCES "public"."rosters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "roster_revisions_roster_id_position_idx" ON "roster_revisions" USING btree ("roster_id","position");--> statement-breakpoint
CREATE INDEX "roster_revisions_user_id_idx" ON "roster_revisions" USING btree ("user_id");