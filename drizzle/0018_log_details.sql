CREATE TABLE IF NOT EXISTS "log_details" (
	"id" serial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"title" text NOT NULL,
	"sections" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "log_details_guild_idx" ON "log_details" USING btree ("guild_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "log_details_created_idx" ON "log_details" USING btree ("created_at");