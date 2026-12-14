CREATE TABLE "deployment_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"roster_id" text NOT NULL,
	"roster_version" bigint NOT NULL,
	"layout_id" text NOT NULL,
	"side" text NOT NULL,
	"name" text NOT NULL,
	"placements" text NOT NULL,
	"created_at" bigint NOT NULL,
	"saved_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "deployment_plans_user_id_idx" ON "deployment_plans" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "deployment_plans_roster_id_idx" ON "deployment_plans" USING btree ("roster_id");