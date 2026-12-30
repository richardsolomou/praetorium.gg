-- A battle kept off the leaderboard counts again, so its players' medals are checked again; raising `RATINGS_VERSION` replays the
-- ratings.
INSERT INTO "achievement_checks" ("user_id", "revision", "checked", "quiet")
SELECT DISTINCT seats."user_id", 1, 0, false
FROM "battle_users" seats
JOIN "user" players ON players."id" = seats."user_id"
WHERE seats."battle_id" IN (
	SELECT "subject_id" FROM "leaderboard_exclusions" WHERE "kind" = 'battle'
	UNION
	SELECT own."battle_id" FROM "battle_users" own
	JOIN "leaderboard_exclusions" excluded ON excluded."kind" = 'player' AND excluded."subject_id" = own."user_id"
)
ORDER BY 1
ON CONFLICT ("user_id") DO UPDATE SET "revision" = "achievement_checks"."revision" + 1;--> statement-breakpoint
DROP TABLE "leaderboard_exclusions" CASCADE;--> statement-breakpoint
DROP TABLE "leaderboard_reviews" CASCADE;
