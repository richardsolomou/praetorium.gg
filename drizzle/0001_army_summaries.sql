CREATE TABLE "army_summaries" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"updated_at" bigint NOT NULL,
	"points" integer,
	"problem" text,
	"fielded" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "army_summaries_user_id_idx" ON "army_summaries" USING btree ("user_id");