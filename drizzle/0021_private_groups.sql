ALTER TABLE "groups" ADD COLUMN "former_token" text;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_former_token_unique" UNIQUE("former_token");--> statement-breakpoint
-- Every group is for friends now: nobody finds it without its link, and its link lets them straight in. A link strangers may already
-- hold would let them in too, so a group that was listed, that approved who joined, or that a public battle's log names (a league from
-- before groups) gets a new one. Its old address still leads its members to it.
UPDATE "groups" SET "former_token" = "token", "token" = replace(gen_random_uuid()::text, '-', '')
WHERE "visibility" <> 'private' OR "admission" <> 'automatic' OR "token" IN (
  SELECT substring("body" from '"sealedEventToken":"([^"]+)"') FROM "commands" WHERE "body" LIKE '%"sealedEventToken":"%'
);--> statement-breakpoint
UPDATE "notices" SET "notice" = replace("notices"."notice", "groups"."former_token", "groups"."token")
FROM "groups" JOIN "group_members" ON "group_members"."group_id" = "groups"."id" AND "group_members"."status" = 'accepted'
WHERE "group_members"."user_id" = "notices"."user_id"
  AND position('"groupToken":"' || "groups"."former_token" || '"' in "notices"."notice") > 0;--> statement-breakpoint
UPDATE "groups" SET "visibility" = 'private', "admission" = 'automatic';--> statement-breakpoint
-- The released server keeps saving groups under its own rules while a deploy replaces it.
CREATE FUNCTION "keep_groups_private"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."visibility" := 'private';
  NEW."admission" := 'automatic';
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "groups_keep_private" BEFORE INSERT OR UPDATE ON "groups" FOR EACH ROW EXECUTE FUNCTION "keep_groups_private"();
