CREATE TABLE "saved_lists" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"list_key" text NOT NULL,
	"list" text NOT NULL,
	"saved_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "saved_lists_user_id_idx" ON "saved_lists" USING btree ("user_id");