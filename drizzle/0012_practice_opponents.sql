-- Playing every side seats an automated account in each place beyond the creator's, and a battle holds four, so every
-- database needs three. They sign in for nobody: no credentials and an address that delivers nowhere. A deployment that
-- already registered its own keeps them; these only make sure three exist.
INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
VALUES
	('practice-opponent-1', 'Practice Opponent', 'practice-opponent-1@praetorium.invalid', false, now(), now()),
	('practice-opponent-2', 'Practice Opponent II', 'practice-opponent-2@praetorium.invalid', false, now(), now()),
	('practice-opponent-3', 'Practice Opponent III', 'practice-opponent-3@praetorium.invalid', false, now(), now())
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Only the rows above, never an account someone signs in to that happens to hold one of these IDs.
INSERT INTO "practice_opponents" ("user_id")
SELECT "user"."id" FROM "user"
WHERE "user"."id" IN ('practice-opponent-1', 'practice-opponent-2', 'practice-opponent-3')
	AND "user"."email" = "user"."id" || '@praetorium.invalid'
	AND NOT EXISTS (SELECT 1 FROM "account" WHERE "account"."userId" = "user"."id")
ON CONFLICT DO NOTHING;
