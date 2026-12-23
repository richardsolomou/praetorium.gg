ALTER TABLE "rosters" ADD COLUMN "has_custom_units" boolean;--> statement-breakpoint
-- Agent tools could write a customisation before this column existed. Every list whose picks name one is marked, so
-- Discover leaves it out; one whose customisation changes nothing is unmarked again on its next save.
UPDATE "rosters" SET "has_custom_units" = true WHERE "picks" LIKE '%"custom"%';
