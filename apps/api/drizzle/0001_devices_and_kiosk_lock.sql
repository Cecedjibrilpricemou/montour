ALTER TABLE "agencies" ADD COLUMN "kiosk_locked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "devices_token_hash_uq" ON "devices" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "devices_agency_idx" ON "devices" USING btree ("agency_id");