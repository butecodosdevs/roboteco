CREATE TABLE IF NOT EXISTS "command_publishes" (
	"scope" text PRIMARY KEY NOT NULL,
	"hash" text NOT NULL,
	"commands" integer NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
