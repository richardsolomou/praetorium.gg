CREATE SEQUENCE "public"."battle_change_revision" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "ability_reminders" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"reminder" text NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "achievement_checks" (
	"user_id" text PRIMARY KEY NOT NULL,
	"revision" bigint NOT NULL,
	"checked" bigint NOT NULL,
	"quiet" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "battle_changes" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"revision" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "battle_choices" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"scope" text NOT NULL,
	"picks" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "battle_digests" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"seq" integer NOT NULL,
	"at" bigint NOT NULL,
	"begun" boolean NOT NULL,
	"finished_at" bigint,
	"digest_key" text NOT NULL,
	"digest" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "battle_drafts" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"listed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "battle_imports" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	CONSTRAINT "battle_imports_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "battle_invites" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"invite" text NOT NULL,
	"invited_ids" text[] NOT NULL,
	CONSTRAINT "battle_invites_invite_unique" UNIQUE("invite")
);
--> statement-breakpoint
CREATE TABLE "battle_results" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"finished_at" bigint NOT NULL,
	"finished_day" integer NOT NULL,
	"result" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "battle_users" (
	"key" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"user_id" text NOT NULL,
	"side" smallint NOT NULL,
	"joined_at" bigint NOT NULL,
	"guest_name" text,
	"claimed_seat" text
);
--> statement-breakpoint
CREATE TABLE "battles" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "battles_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "calendar_feeds" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "calendar_feeds_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "collection" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"entry_id" text NOT NULL,
	"at" bigint NOT NULL,
	"models" integer,
	"built" integer,
	"painted" integer,
	"counts_as" text[]
);
--> statement-breakpoint
CREATE TABLE "collection_photo_deletion" (
	"photo_id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collection_photo_like" (
	"key" text PRIMARY KEY NOT NULL,
	"photo_id" text NOT NULL,
	"user_id" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collection_photo" (
	"photo_id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"user_id" text NOT NULL,
	"entry_id" text NOT NULL,
	"at" bigint NOT NULL,
	"likes" integer,
	"review" text
);
--> statement-breakpoint
CREATE TABLE "collection_wish" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"entry_id" text NOT NULL,
	"wanted" integer NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commands" (
	"key" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"seq" integer NOT NULL,
	"user_id" text NOT NULL,
	"at" bigint NOT NULL,
	"body" text NOT NULL,
	"operation_id" text
);
--> statement-breakpoint
CREATE TABLE "derived_state" (
	"name" text PRIMARY KEY NOT NULL,
	"cursor" bigint NOT NULL,
	"seen" bigint NOT NULL,
	"version" text NOT NULL,
	"ratings" text NOT NULL,
	"versions_at" bigint NOT NULL,
	"ratings_from" bigint,
	"replays" bigint NOT NULL,
	"holder" text NOT NULL,
	"held_until" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "earned_achievements" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"achievement_id" text NOT NULL,
	"earned_at" bigint,
	"held" boolean NOT NULL,
	"seen" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_battlefields" (
	"key" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"round" integer NOT NULL,
	"table" integer NOT NULL,
	"pattern_id" text NOT NULL,
	"terrain_layout_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_battles" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_squads" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_accounts" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favourite_datasheets" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"entry_id" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favourite_detachments" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"catalogue_id" text NOT NULL,
	"detachment_id" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "favourite_factions" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"catalogue_id" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "friend_invites" (
	"token" text PRIMARY KEY NOT NULL,
	"inviter_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "friend_invites_inviter_id_unique" UNIQUE("inviter_id")
);
--> statement-breakpoint
CREATE TABLE "friendships" (
	"key" text PRIMARY KEY NOT NULL,
	"requester_id" text NOT NULL,
	"addressee_id" text NOT NULL,
	"requested_at" bigint NOT NULL,
	"accepted_at" bigint
);
--> statement-breakpoint
CREATE TABLE "group_battles" (
	"battle_id" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_league_players" (
	"key" text PRIMARY KEY NOT NULL,
	"league_id" text NOT NULL,
	"user_id" text NOT NULL,
	"joined_at" bigint NOT NULL,
	"withdrawn" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "group_leagues" (
	"id" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL,
	"seed" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"published_at" bigint,
	"deadlines" text,
	"reminded_deadlines" text,
	"clock_limit_minutes" integer,
	CONSTRAINT "group_leagues_group_id_unique" UNIQUE("group_id")
);
--> statement-breakpoint
CREATE TABLE "group_members" (
	"key" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" text NOT NULL,
	"role" text NOT NULL,
	"joined_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"visibility" text NOT NULL,
	"admission" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "groups_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "guest_seats" (
	"seat_id" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"invite" text NOT NULL,
	"device_hash" text,
	"joined_at" bigint,
	CONSTRAINT "guest_seats_invite_unique" UNIQUE("invite")
);
--> statement-breakpoint
CREATE TABLE "hidden_list_games" (
	"event_id" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL,
	"creator_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"time_zone" text,
	"superseded_at" bigint,
	"league_id" text
);
--> statement-breakpoint
CREATE TABLE "imported_seats" (
	"key" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"player" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "list_filter_preferences" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"scope" text NOT NULL,
	"preferences" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" bigint PRIMARY KEY GENERATED BY DEFAULT AS IDENTITY (sequence name "notices_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"notice" text NOT NULL,
	"at" bigint NOT NULL,
	"read_at" bigint
);
--> statement-breakpoint
CREATE TABLE "past_group_leagues" (
	"id" text PRIMARY KEY NOT NULL,
	"group_id" text NOT NULL,
	"published_at" bigint NOT NULL,
	"ended_at" bigint NOT NULL,
	"players" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_defaults" (
	"user_id" text PRIMARY KEY NOT NULL,
	"roster_visibility" text NOT NULL,
	"battle_size" integer NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "practice_opponents" (
	"user_id" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_tokens" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"platform" text NOT NULL,
	"created_at" bigint NOT NULL,
	"last_seen_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rating_steps" (
	"key" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"player_id" text NOT NULL,
	"holder" text NOT NULL,
	"table" text NOT NULL,
	"finished_at" bigint NOT NULL,
	"finished_day" integer NOT NULL,
	"mu" double precision NOT NULL,
	"sigma" double precision NOT NULL,
	"rating" integer NOT NULL,
	"change" integer NOT NULL,
	"battles" integer NOT NULL,
	"won" integer NOT NULL,
	"lost" integer NOT NULL,
	"drawn" integer NOT NULL,
	"points" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recent_matchups" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"shared" text NOT NULL,
	"attacker" text NOT NULL,
	"defender" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster_conversions" (
	"roster_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"converted_at" bigint NOT NULL,
	"points_before" integer NOT NULL,
	"points_after" integer NOT NULL,
	"disposition_before" text,
	"disposition_after" text,
	"repick" text NOT NULL,
	"points" text NOT NULL,
	"carried" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster_engagement" (
	"key" text PRIMARY KEY NOT NULL,
	"list_key" text NOT NULL,
	"reader" text NOT NULL,
	"list" text NOT NULL,
	"kept" boolean NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster_folders" (
	"user_id" text PRIMARY KEY NOT NULL,
	"folders" text NOT NULL,
	"at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster_loans" (
	"key" text PRIMARY KEY NOT NULL,
	"roster_id" text NOT NULL,
	"owner_id" text NOT NULL,
	"borrower_id" text NOT NULL,
	"lent_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster_points_marks" (
	"roster_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"revision" text NOT NULL,
	"updated_at" bigint NOT NULL,
	"points" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster_points_revisions" (
	"revision" text PRIMARY KEY NOT NULL,
	"order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "roster_sync" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"version" bigint NOT NULL,
	"deleted" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rosters" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"catalogue_id" text NOT NULL,
	"detachment_id" text,
	"disposition" text,
	"limit" integer NOT NULL,
	"picks" text NOT NULL,
	"prep" text,
	"tags" text NOT NULL,
	"waived_rules" text NOT NULL,
	"optional_rules" text NOT NULL,
	"borrowed_detachment_id" text,
	"visibility" text NOT NULL,
	"source" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	"automatic_name" boolean,
	"base_roster_id" text,
	"locked" boolean,
	"points_budget" integer,
	"copied_from_roster_id" text,
	"archived" boolean,
	"sharing_declined" boolean,
	"printed_defaults" boolean,
	"unit_count" integer
);
--> statement-breakpoint
CREATE TABLE "round_pairings" (
	"key" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"round" integer NOT NULL,
	"table" integer NOT NULL,
	"a_id" text NOT NULL,
	"b_id" text,
	"battle_id" text
);
--> statement-breakpoint
CREATE TABLE "scoring_drafts" (
	"key" text PRIMARY KEY NOT NULL,
	"battle_id" text NOT NULL,
	"player_id" text NOT NULL,
	"body" text NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sealed_event_entries" (
	"key" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" text NOT NULL,
	"joined_at" bigint NOT NULL,
	"roster_id" text,
	"roster_name" text,
	"roster_snapshot" text,
	"submitted_at" bigint,
	"required_limit" integer,
	"team_id" text,
	"dropped_at" bigint,
	"checked_in_at" bigint,
	"squad_id" text,
	"unsealed_at" bigint
);
--> statement-breakpoint
CREATE TABLE "sealed_event_team_warlords" (
	"key" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sealed_event_teams" (
	"key" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"team_id" text NOT NULL,
	"disposition" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sealed_events" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"format" text,
	"roster_limit" integer,
	"allowances" text,
	"rounds" integer,
	"points_budget" integer,
	"plays_at" bigint,
	"seal_by" bigint,
	"created_at" bigint NOT NULL,
	"revealed_at" bigint,
	"revealed_by" text,
	"solo_points" integer,
	"ally_points" integer,
	"reminded_at" bigint,
	"shared_points" boolean,
	"round_ends_at" bigint,
	"schedule_first" boolean,
	"clock_limit_minutes" integer,
	"team_size" integer,
	"team_scoring" text,
	"side_locks" text,
	CONSTRAINT "sealed_events_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "squad_matches" (
	"key" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"round" integer NOT NULL,
	"table" integer NOT NULL,
	"a_id" text NOT NULL,
	"b_id" text
);
--> statement-breakpoint
CREATE TABLE "squad_picks" (
	"key" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"round" integer NOT NULL,
	"table" integer NOT NULL,
	"squad_id" text NOT NULL,
	"step" integer NOT NULL,
	"user_ids" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "standings" (
	"holder" text PRIMARY KEY NOT NULL,
	"table" text NOT NULL,
	"player_id" text NOT NULL,
	"battle_id" text NOT NULL,
	"finished_at" bigint NOT NULL,
	"mu" double precision NOT NULL,
	"sigma" double precision NOT NULL,
	"rating" integer NOT NULL,
	"battles" integer NOT NULL,
	"won" integer NOT NULL,
	"lost" integer NOT NULL,
	"drawn" integer NOT NULL,
	"points" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" bigint NOT NULL,
	"result" text NOT NULL,
	"outcome" text NOT NULL,
	"message" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tournament_admins" (
	"key" text PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"user_id" text NOT NULL,
	"added_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tournaments" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"event_id" text NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"visibility" text NOT NULL,
	"admission" text NOT NULL,
	"player_limit" integer,
	"created_at" bigint NOT NULL,
	CONSTRAINT "tournaments_token_unique" UNIQUE("token"),
	CONSTRAINT "tournaments_event_id_unique" UNIQUE("event_id")
);
--> statement-breakpoint
CREATE TABLE "unit_loadouts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"catalogue_id" text NOT NULL,
	"pick" text NOT NULL,
	"created_at" bigint NOT NULL,
	"joined" text
);
--> statement-breakpoint
CREATE TABLE "user_onboarding" (
	"user_id" text PRIMARY KEY NOT NULL,
	"welcomed" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_onboarding_tasks" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"task" text NOT NULL,
	"state" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "web_push_subscriptions" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" bigint NOT NULL,
	"last_seen_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ability_reminders_user_id_idx" ON "ability_reminders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "battle_changes_revision_idx" ON "battle_changes" USING btree ("revision");--> statement-breakpoint
CREATE INDEX "battle_choices_user_id_idx" ON "battle_choices" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "battle_digests_at_idx" ON "battle_digests" USING btree ("at" DESC NULLS LAST,"battle_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "battle_drafts_user_id_idx" ON "battle_drafts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "battle_results_finished_day_idx" ON "battle_results" USING btree ("finished_day");--> statement-breakpoint
CREATE INDEX "battle_users_battle_id_idx" ON "battle_users" USING btree ("battle_id");--> statement-breakpoint
CREATE INDEX "battle_users_user_id_idx" ON "battle_users" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collection_user_id_idx" ON "collection" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collection_photo_like_photo_id_idx" ON "collection_photo_like" USING btree ("photo_id");--> statement-breakpoint
CREATE INDEX "collection_photo_like_user_id_idx" ON "collection_photo_like" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collection_photo_row" ON "collection_photo" USING btree ("key");--> statement-breakpoint
CREATE INDEX "collection_photo_user_id_idx" ON "collection_photo" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "collection_photo_entry_id_idx" ON "collection_photo" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "collection_wish_user_id_idx" ON "collection_wish" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "commands_battle_id_seq_idx" ON "commands" USING btree ("battle_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "commands_battle_id_operation_id_idx" ON "commands" USING btree ("battle_id","operation_id") WHERE "commands"."operation_id" is not null;--> statement-breakpoint
CREATE INDEX "commands_user_id_idx" ON "commands" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "earned_achievements_user_id_idx" ON "earned_achievements" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "event_battlefields_event_id_idx" ON "event_battlefields" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "event_battles_event_id_idx" ON "event_battles" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "event_squads_event_id_idx" ON "event_squads" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "external_accounts_user_id_idx" ON "external_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "favourite_datasheets_user_id_idx" ON "favourite_datasheets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "favourite_detachments_user_id_idx" ON "favourite_detachments" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "favourite_factions_user_id_idx" ON "favourite_factions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "friendships_requester_id_idx" ON "friendships" USING btree ("requester_id");--> statement-breakpoint
CREATE INDEX "friendships_addressee_id_idx" ON "friendships" USING btree ("addressee_id");--> statement-breakpoint
CREATE INDEX "group_battles_group_id_idx" ON "group_battles" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "group_league_players_league_id_idx" ON "group_league_players" USING btree ("league_id");--> statement-breakpoint
CREATE INDEX "group_league_players_user_id_idx" ON "group_league_players" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "group_members_group_id_idx" ON "group_members" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "group_members_user_id_idx" ON "group_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "groups_owner_id_idx" ON "groups" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "guest_seats_battle_id_idx" ON "guest_seats" USING btree ("battle_id");--> statement-breakpoint
CREATE INDEX "hidden_list_games_group_id_idx" ON "hidden_list_games" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "imported_seats_battle_id_idx" ON "imported_seats" USING btree ("battle_id");--> statement-breakpoint
CREATE INDEX "imported_seats_player_idx" ON "imported_seats" USING btree ("player");--> statement-breakpoint
CREATE INDEX "list_filter_preferences_user_id_idx" ON "list_filter_preferences" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notices_user_id_idx" ON "notices" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "past_group_leagues_group_id_idx" ON "past_group_leagues" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "push_tokens_user_id_idx" ON "push_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "rating_steps_battle_id_idx" ON "rating_steps" USING btree ("battle_id");--> statement-breakpoint
CREATE INDEX "rating_steps_player_id_idx" ON "rating_steps" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "rating_steps_holder_idx" ON "rating_steps" USING btree ("holder");--> statement-breakpoint
CREATE INDEX "rating_steps_finished_day_idx" ON "rating_steps" USING btree ("finished_day");--> statement-breakpoint
CREATE INDEX "recent_matchups_user_id_idx" ON "recent_matchups" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "roster_conversions_user_id_idx" ON "roster_conversions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "roster_engagement_list_key_idx" ON "roster_engagement" USING btree ("list_key");--> statement-breakpoint
CREATE INDEX "roster_engagement_reader_idx" ON "roster_engagement" USING btree ("reader");--> statement-breakpoint
CREATE INDEX "roster_loans_roster_id_idx" ON "roster_loans" USING btree ("roster_id");--> statement-breakpoint
CREATE INDEX "roster_loans_borrower_id_idx" ON "roster_loans" USING btree ("borrower_id");--> statement-breakpoint
CREATE INDEX "roster_points_marks_user_id_idx" ON "roster_points_marks" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "roster_sync_user_id_idx" ON "roster_sync" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "rosters_user_id_created_at_idx" ON "rosters" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "rosters_visibility_idx" ON "rosters" USING btree ("visibility");--> statement-breakpoint
CREATE INDEX "round_pairings_event_id_idx" ON "round_pairings" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "scoring_drafts_battle_id_idx" ON "scoring_drafts" USING btree ("battle_id");--> statement-breakpoint
CREATE INDEX "sealed_event_entries_event_id_idx" ON "sealed_event_entries" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "sealed_event_entries_user_id_idx" ON "sealed_event_entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sealed_event_team_warlords_event_id_idx" ON "sealed_event_team_warlords" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "sealed_event_teams_event_id_idx" ON "sealed_event_teams" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "squad_matches_event_id_idx" ON "squad_matches" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "squad_picks_event_id_idx" ON "squad_picks" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "standings_table_idx" ON "standings" USING btree ("table");--> statement-breakpoint
CREATE INDEX "standings_player_id_idx" ON "standings" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "sync_receipts_owner_created_at_idx" ON "sync_receipts" USING btree ("owner","created_at");--> statement-breakpoint
CREATE INDEX "tournament_admins_tournament_id_idx" ON "tournament_admins" USING btree ("tournament_id");--> statement-breakpoint
CREATE INDEX "tournament_admins_user_id_idx" ON "tournament_admins" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tournaments_owner_id_idx" ON "tournaments" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "unit_loadouts_user_id_idx" ON "unit_loadouts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_onboarding_tasks_user_id_idx" ON "user_onboarding_tasks" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "web_push_subscriptions_user_id_idx" ON "web_push_subscriptions" USING btree ("user_id");