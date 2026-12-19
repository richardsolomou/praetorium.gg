CREATE TABLE "mcpAuthorizationConsent" (
	"authorizationCodeId" text PRIMARY KEY NOT NULL,
	"consentId" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcpAuthorizationConsent" ADD CONSTRAINT "mcpAuthorizationConsent_consentId_oauthConsent_id_fk" FOREIGN KEY ("consentId") REFERENCES "public"."oauthConsent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcpAuthorizationConsent_consentId_idx" ON "mcpAuthorizationConsent" USING btree ("consentId");--> statement-breakpoint
-- A refresh token issued before this table existed takes the consent its authorization was granted under: the newest of
-- the player's consents for the app made by the time the authorization's first refresh token was issued. An
-- authorization older than every consent the player holds for the app now, whose own consent has ended, takes none, so
-- its next refresh fails.
INSERT INTO "mcpAuthorizationConsent" ("authorizationCodeId", "consentId")
SELECT "authorization"."authorizationCodeId", "consent"."id"
FROM (
	SELECT "authorizationCodeId", "userId", "clientId", min("createdAt") AS "issuedAt"
	FROM "oauthRefreshToken"
	WHERE "authorizationCodeId" IS NOT NULL
	GROUP BY "authorizationCodeId", "userId", "clientId"
) AS "authorization"
CROSS JOIN LATERAL (
	SELECT "oauthConsent"."id" FROM "oauthConsent"
	WHERE "oauthConsent"."userId" = "authorization"."userId"
		AND "oauthConsent"."clientId" = "authorization"."clientId"
		AND "oauthConsent"."createdAt" <= "authorization"."issuedAt"
	ORDER BY "oauthConsent"."createdAt" DESC
	LIMIT 1
) AS "consent"
ON CONFLICT DO NOTHING;
