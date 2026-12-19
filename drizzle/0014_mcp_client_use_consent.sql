ALTER TABLE "mcpClientUse" ADD COLUMN "consentId" text;--> statement-breakpoint
ALTER TABLE "mcpClientUse" ADD CONSTRAINT "mcpClientUse_consentId_oauthConsent_id_fk" FOREIGN KEY ("consentId") REFERENCES "public"."oauthConsent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcpClientUse_consentId_idx" ON "mcpClientUse" USING btree ("consentId");--> statement-breakpoint
-- A use counted for a grant only when it came after the grant was made, so bind each row to the grant it already
-- counted for. The rest (a use left by a revoked app or an account recovery) name none: Connected apps ignores them,
-- and the app's next call replaces them.
UPDATE "mcpClientUse" SET "consentId" = (
	SELECT "oauthConsent"."id" FROM "oauthConsent"
	WHERE "oauthConsent"."userId" = "mcpClientUse"."userId"
		AND "oauthConsent"."clientId" = "mcpClientUse"."clientId"
		AND "oauthConsent"."createdAt" <= "mcpClientUse"."lastUsedAt"
	ORDER BY "oauthConsent"."createdAt" DESC
	LIMIT 1
);
