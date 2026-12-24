CREATE TABLE "leaderboard_reviews" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"reasons" text[] NOT NULL,
	"reviewed_by" text,
	"reviewed_at" bigint NOT NULL
);
