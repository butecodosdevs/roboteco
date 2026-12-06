// The migration chain has to converge from a database whose ledger came from a
// different build.
//
// ## The bug this exists for
//
// `drizzle-orm` decides whether to run an entry by comparing the journal's
// `when` against the biggest `created_at` in `drizzle.__drizzle_migrations`:
//
//   if (!lastDbMigration || Number(lastDbMigration.created_at) < migration.folderMillis)
//
// It never looks at `hash` and never at `idx`. So a migration whose `when` is
// older than the ledger's watermark is skipped FOREVER, and one whose `when` is
// newer but whose objects already exist dies with `42P07`.
//
// That is exactly what production hit: the panel SQL was published once as
// `0014_funny_miss_america` (ledger `created_at=1795836771528`) and then
// renumbered to `0016_panel_auth`, while two migrations that production had
// never seen were slotted in BELOW that watermark. Deploy died in the
// `initContainer` and, with `strategy: Recreate`, took the bot down.
//
// ## Why the existing `Migrate` step in CI missed it
//
// `ci.yml` migrates an EMPTY database, where the journal and the ledger are born
// together and the order is never in question. The interesting databases are
// the ones that already applied something — real ones.
//
// So this test builds the hostile case on purpose: apply the whole chain, then
// pretend an older build had applied only the last few entries (drop their
// objects, keep only their ledger rows), then migrate again. Anything guarded
// wrongly fails here with `42P07` instead of on a deploy.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const migrationsFolder = resolve(import.meta.dirname, '../../drizzle');
const baseUrl = process.env.DATABASE_URL ?? 'postgres://roboteco:roboteco@localhost:5432/roboteco';
const scratchDb = `roboteco_migrate_check_${process.pid}`;

// `DATABASE_URL` already names a server and a database we may touch, so the
// scratch database is the same server with a throwaway name. This keeps the dev
// database untouched and avoids schema tricks: the migrations reference
// `public.` by name, so they need a real `public`.
function withDb(url: string, name: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

const admin = postgres(withDb(baseUrl, 'postgres'), { max: 1, onnotice: () => {} });

before(async () => {
  await admin.unsafe(`DROP DATABASE IF EXISTS ${scratchDb}`);
  await admin.unsafe(`CREATE DATABASE ${scratchDb}`);
});

after(async () => {
  await admin.unsafe(`DROP DATABASE IF EXISTS ${scratchDb}`);
  await admin.end({ timeout: 5 });
});

async function applyChain(): Promise<void> {
  const sql = postgres(withDb(baseUrl, scratchDb), { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(sql), { migrationsFolder });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

type JournalEntry = { idx: number; when: number; tag: string };

// What actually exists, asked of Postgres rather than of the ledger: the ledger
// is the thing that lied.
async function schemaState(): Promise<{ tables: string[]; safetyColumns: number }> {
  const sql = postgres(withDb(baseUrl, scratchDb), { max: 1, onnotice: () => {} });
  try {
    const tables = await sql<{ tablename: string }[]>`
      select tablename from pg_tables where schemaname = 'public' order by 1`;
    const counted = await sql<{ count: string }[]>`
      select count(*)::text as count from information_schema.columns
      where table_name = 'guilds' and column_name like 'safety%'`;
    return {
      tables: tables.map((row) => row.tablename),
      safetyColumns: Number(counted[0]?.count ?? 0),
    };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

// The tables the journal promises. Every `CREATE TABLE` in the chain has to end
// up in `public`, whatever the starting ledger said.
const expectedTables = (() => {
  const names = new Set<string>();
  const journal = JSON.parse(readFileSync(resolve(migrationsFolder, 'meta/_journal.json'), 'utf8'));
  for (const entry of journal.entries as JournalEntry[]) {
    const sqlText = readFileSync(resolve(migrationsFolder, `${entry.tag}.sql`), 'utf8');
    for (const match of sqlText.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?"([a-z_]+)"/g)) {
      const [, table] = match;
      if (table) names.add(table);
    }
  }
  return [...names].sort();
})();

test('fresh database gets every table the chain declares', async () => {
  await applyChain();

  const { tables } = await schemaState();
  assert.deepEqual(tables, expectedTables);
  // Guard against the regex above silently matching nothing, which would make
  // the comparison vacuously true: every chain has the core tables.
  assert.ok(
    expectedTables.length > 20,
    `expected the whole schema, got ${expectedTables.length} tables`,
  );
  assert.ok(expectedTables.includes('guilds'));
});

// The exact ledger production had, before the failed deploy: 14 entries from the
// older build plus the panel SQL recorded under its old name at its old
// timestamp. Copied from `select id, hash, created_at from drizzle.__drizzle_migrations`
// on the running bot, abbreviated to the two facts that matter — the watermark
// and the hash of the panel SQL.
const productionLedger = {
  // `0014_funny_miss_america.sql` on the deployed image; the same bytes are now
  // `0016_panel_auth.sql`. Drizzle compares `when`, not this hash, which is why
  // renaming the file did not make production recognise it.
  panelHash: '500c8db770a3d4051b234ae31cd4a9f68e82bedd3748f8bb9db3e13f06d5b77c',
  panelWhen: 1795836771528,
};

test('a ledger from another build does not make the chain skip or collide', async () => {
  // Reshape the database into production's state: every entry up to the panel is
  // applied, the panel is applied under its old timestamp, and the tables that
  // came later in the journal are missing.
  const sql = postgres(withDb(baseUrl, scratchDb), { max: 1, onnotice: () => {} });
  try {
    await sql`delete from drizzle.__drizzle_migrations where created_at > ${productionLedger.panelWhen}`;
    await sql`insert into drizzle.__drizzle_migrations ("hash", "created_at")
              values (${productionLedger.panelHash}, ${productionLedger.panelWhen})`;

    // What production was missing, asked of Postgres earlier and confirmed absent
    // there: `reaction_roles` did not exist and `guilds` had no `safety%` columns.
    // The panel objects did exist under the old name, which is why re-creating
    // them is what produced `42P07`.
    await sql.unsafe('DROP TABLE IF EXISTS "reaction_roles" CASCADE');
    await sql.unsafe('DROP TABLE IF EXISTS "voice_schedules" CASCADE');
    await sql.unsafe(
      'ALTER TABLE "guilds" DROP COLUMN IF EXISTS "safety_enabled", DROP COLUMN IF EXISTS "safety_timeout_minutes"',
    );
  } finally {
    await sql.end({ timeout: 5 });
  }

  // This is the step that died in the `initContainer`: `command_usage` already
  // existed and the statement was not guarded.
  await applyChain();

  const { tables, safetyColumns } = await schemaState();
  assert.deepEqual(tables, expectedTables);
  assert.equal(
    safetyColumns,
    2,
    'the safety columns must be added, not skipped for being older than the watermark',
  );
});

test('a database that followed the other history converges to the same schema', async () => {
  // `main` shipped `0014_wonderful_kinsey_walden` + `0015_safety` BEFORE the
  // panel existed here, so a database that deployed `main` has the opposite
  // holes: reaction roles and safety present, auth missing. Both histories must
  // end in the same place.
  const sql = postgres(withDb(baseUrl, scratchDb), { max: 1, onnotice: () => {} });
  try {
    // Keep the watermark below the journal's newest entries so everything after it
    // is considered applyable, exactly like a fresh `main` deployment would be.
    await sql`delete from drizzle.__drizzle_migrations where created_at > ${productionLedger.panelWhen}`;
    for (const table of [
      'command_usage',
      'voice_schedules',
      'auth_account',
      'auth_session',
      'auth_user',
      'auth_verification',
    ]) {
      await sql.unsafe(`DROP TABLE IF EXISTS "${table}" CASCADE`);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }

  await applyChain();

  const { tables, safetyColumns } = await schemaState();
  assert.deepEqual(tables, expectedTables);
  assert.equal(safetyColumns, 2);
});

test('running the chain a second time is a no-op, not an error', async () => {
  await applyChain();
  await applyChain();

  const { tables } = await schemaState();
  assert.deepEqual(tables, expectedTables);
});
