CREATE TABLE "battle_combat_freezes" (
	"key" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"roster_seq" integer NOT NULL,
	"body" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "battle_combat_freezes_battle_id_idx" ON "battle_combat_freezes" USING btree ("battle_id");