-- Safety settings on `guilds`.
--
-- ## Why `IF NOT EXISTS`
--
-- Drizzle compares only `when` against the ledger's biggest `created_at`, never
-- `hash` and never `idx`. Both live databases are older than this entry, so it
-- runs on both — including on the one that already has these columns. See the
-- long note in `0014_wonderful_kinsey_walden.sql`.

ALTER TABLE "guilds" ADD COLUMN IF NOT EXISTS "safety_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "guilds" ADD COLUMN IF NOT EXISTS "safety_timeout_minutes" integer;
