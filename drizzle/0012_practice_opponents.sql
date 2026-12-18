-- Playing every side seats an automated account in each place beyond the creator's, and a battle holds four, so every
-- database needs three. They sign in for nobody: no credentials and an address that delivers nowhere. The address is
-- random, as anyone could sign up with a fixed one first and make its insert skip. A deployment that already
-- registered its own keeps them; these only make sure three exist.
INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
VALUES
	('practice-opponent-1', 'Practice Opponent', 'practice-opponent-' || gen_random_uuid() || '@praetorium.invalid', false, now(), now()),
	('practice-opponent-2', 'Practice Opponent II', 'practice-opponent-' || gen_random_uuid() || '@praetorium.invalid', false, now(), now()),
	('practice-opponent-3', 'Practice Opponent III', 'practice-opponent-' || gen_random_uuid() || '@praetorium.invalid', false, now(), now())
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Nobody picks an account's ID, so these IDs hold the rows above or an older seed's automated account. Either way,
-- never one that someone signs in to.
INSERT INTO "practice_opponents" ("user_id")
SELECT "user"."id" FROM "user"
WHERE "user"."id" IN ('practice-opponent-1', 'practice-opponent-2', 'practice-opponent-3')
	AND NOT EXISTS (SELECT 1 FROM "account" WHERE "account"."userId" = "user"."id")
ON CONFLICT DO NOTHING;
