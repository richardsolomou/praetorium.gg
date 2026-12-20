CREATE TABLE "nativeAppKey" (
	"keyId" text PRIMARY KEY NOT NULL,
	"publicKey" text NOT NULL,
	"counter" bigint NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"usedAt" timestamp with time zone NOT NULL
);
