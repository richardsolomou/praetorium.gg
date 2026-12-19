CREATE TABLE "mcpAuthorizationConsent" (
	"authorizationCodeId" text PRIMARY KEY NOT NULL,
	"consentId" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcpAuthorizationConsent" ADD CONSTRAINT "mcpAuthorizationConsent_consentId_oauthConsent_id_fk" FOREIGN KEY ("consentId") REFERENCES "public"."oauthConsent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mcpAuthorizationConsent_consentId_idx" ON "mcpAuthorizationConsent" USING btree ("consentId");--> statement-breakpoint
-- A refresh token issued before this table existed takes the consent its authorization was granted under: the newest of
-- the player's consents for the app made by the time the authorization's first refresh token was issued, when that
-- consent still covers the token's MCP scopes, offline access and resources. Consents are stamped to the second, so one
-- made in the same second as that token counts as made by then. A consent can be updated in place since, so one that no
-- longer covers the token says nothing about which consent issued it: the authorization takes none, as does one with no
-- consent made by then, and fails its next refresh.
INSERT INTO "mcpAuthorizationConsent" ("authorizationCodeId", "consentId")
SELECT "authorization"."authorizationCodeId", "consent"."id"
FROM (
	SELECT DISTINCT ON ("authorizationCodeId") "authorizationCodeId", "userId", "clientId", "createdAt" AS "issuedAt",
		array(SELECT "scope" FROM unnest("scopes") AS "scope" WHERE "scope" IN ('offline_access', 'mcp:read', 'mcp:write', 'mcp:manage')) AS "scopes",
		coalesce("resources", '{}') AS "resources"
	FROM "oauthRefreshToken"
	WHERE "authorizationCodeId" IS NOT NULL
	ORDER BY "authorizationCodeId", "createdAt", "id"
) AS "authorization"
CROSS JOIN LATERAL (
	SELECT "oauthConsent"."id", "oauthConsent"."scopes", "oauthConsent"."resources" FROM "oauthConsent"
	WHERE "oauthConsent"."userId" = "authorization"."userId"
		AND "oauthConsent"."clientId" = "authorization"."clientId"
		AND "oauthConsent"."createdAt" <= "authorization"."issuedAt"
	ORDER BY "oauthConsent"."createdAt" DESC
	LIMIT 1
) AS "consent"
WHERE "consent"."scopes" @> "authorization"."scopes"
	AND "consent"."resources" @> "authorization"."resources"
ON CONFLICT DO NOTHING;
