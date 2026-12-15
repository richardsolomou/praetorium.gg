CREATE TABLE "kofiSupporter" (
	"discordId" text PRIMARY KEY NOT NULL,
	"public" boolean NOT NULL,
	"paidAt" bigint NOT NULL,
	"expiresAt" bigint NOT NULL
);
