CREATE TABLE "nativeAppKey" (
	"keyId" text PRIMARY KEY NOT NULL,
	"publicKey" text NOT NULL,
	"counter" bigint NOT NULL,
	"environment" text NOT NULL
);
