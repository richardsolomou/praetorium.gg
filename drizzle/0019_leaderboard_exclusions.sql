CREATE TABLE "leaderboard_exclusions" (
	"key" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"excluded_by" text,
	"excluded_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "battle_results" ADD COLUMN "hand_points" integer;--> statement-breakpoint
ALTER TABLE "battle_results" ADD COLUMN "played_ms" bigint;--> statement-breakpoint
CREATE INDEX "battle_results_hand_points_idx" ON "battle_results" USING btree ("hand_points");--> statement-breakpoint
CREATE INDEX "battle_results_played_ms_idx" ON "battle_results" USING btree ("played_ms");