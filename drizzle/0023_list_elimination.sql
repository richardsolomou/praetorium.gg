ALTER TABLE "group_leagues" ADD COLUMN "lists_each" integer;--> statement-breakpoint
ALTER TABLE "group_leagues" ADD COLUMN "list_variety" text;--> statement-breakpoint
ALTER TABLE "group_leagues" ADD COLUMN "round_notice" integer;--> statement-breakpoint
ALTER TABLE "hidden_list_games" ADD COLUMN "league_slot" integer;--> statement-breakpoint
ALTER TABLE "past_group_leagues" ADD COLUMN "lists_each" integer;--> statement-breakpoint
ALTER TABLE "round_pairings" ADD COLUMN "a_list" integer;--> statement-breakpoint
ALTER TABLE "round_pairings" ADD COLUMN "b_list" integer;