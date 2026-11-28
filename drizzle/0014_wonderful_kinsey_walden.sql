-- Reaction roles on existing messages.
--
-- ## Why `IF NOT EXISTS` everywhere
--
-- Drizzle does not compare `idx` or `hash`: it applies a migration when
-- `when` in `meta/_journal.json` is GREATER than the biggest `created_at` in
-- `drizzle.__drizzle_migrations`, and silently SKIPS it otherwise.
--
-- Two live databases disagree about history. Production ran the panel
-- migration first (ledger row `when=1795836771528`) and never got this table;
-- a database that followed `main` has this table and no panel. There is no
-- single order of `when` values that makes both histories "already applied",
-- so every step here is written to survive being replayed on a database that
-- already has the object. A no-op is the correct outcome, not an error.

CREATE TABLE IF NOT EXISTS "reaction_roles" (
	"message_id" text NOT NULL,
	"emoji" text NOT NULL,
	"guild_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"role_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reaction_roles_message_id_emoji_pk" PRIMARY KEY("message_id","emoji")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reaction_roles_guild_idx" ON "reaction_roles" USING btree ("guild_id");
