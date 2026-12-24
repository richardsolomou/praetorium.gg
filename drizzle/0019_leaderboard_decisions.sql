CREATE TABLE "leaderboard_exclusions" (
	"key" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"subject_id" text NOT NULL,
	"excluded_by" text,
	"excluded_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leaderboard_reviews" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"reasons" text[] NOT NULL,
	"reviewed_by" text,
	"reviewed_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "battle_results" ADD COLUMN "hand_points" integer;--> statement-breakpoint
ALTER TABLE "battle_results" ADD COLUMN "played_ms" bigint;