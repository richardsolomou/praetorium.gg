CREATE TABLE "mcpClientUse" (
	"userId" text NOT NULL,
	"clientId" text NOT NULL,
	"lastUsedAt" timestamp with time zone NOT NULL,
	CONSTRAINT "mcpClientUse_userId_clientId_pk" PRIMARY KEY("userId","clientId")
);
--> statement-breakpoint
ALTER TABLE "mcpClientUse" ADD CONSTRAINT "mcpClientUse_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcpClientUse" ADD CONSTRAINT "mcpClientUse_clientId_oauthClient_clientId_fk" FOREIGN KEY ("clientId") REFERENCES "public"."oauthClient"("clientId") ON DELETE cascade ON UPDATE no action;