CREATE TABLE "sync_credentials" (
	"agency_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sync_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sync_credentials_token_hash_uq" ON "sync_credentials" USING btree ("token_hash");