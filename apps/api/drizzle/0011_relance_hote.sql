ALTER TABLE "visits" ADD COLUMN "reminder_token_hash" text;--> statement-breakpoint
ALTER TABLE "visits" ADD COLUMN "link_base_url" text;--> statement-breakpoint
CREATE UNIQUE INDEX "visits_reminder_token_uq" ON "visits" USING btree ("reminder_token_hash");