CREATE TABLE "battle_combat_freezes" (
	"key" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"roster_seq" integer NOT NULL,
	"status" text NOT NULL,
	"body" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"deferred_since" bigint
);
--> statement-breakpoint
ALTER TABLE "battle_combat_freezes" ADD CONSTRAINT "battle_combat_freezes_key_commands_key_fk" FOREIGN KEY ("key") REFERENCES "public"."commands"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "battle_combat_freezes" ADD CONSTRAINT "battle_combat_freezes_battle_id_battles_id_fk" FOREIGN KEY ("battle_id") REFERENCES "public"."battles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "battle_combat_freezes_battle_id_idx" ON "battle_combat_freezes" USING btree ("battle_id");--> statement-breakpoint
CREATE INDEX "battle_combat_freezes_status_key_idx" ON "battle_combat_freezes" USING btree ("status","key");